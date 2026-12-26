# Local administrative tool. Run from a trusted terminal with transcription disabled.
# This tool changes only the passwordHash and updatedAt columns for the two approved admins.
param(
    [switch]$ConfirmCredentialChange,
    [ValidateSet('stagesync_finals_test', 'stagesync_db')]
    [string]$TargetDatabase = 'stagesync_finals_test',
    [ValidateSet('TestConnection', 'DefaultConnection')]
    [string]$ConnectionName = 'TestConnection'
)
$ErrorActionPreference = 'Stop'
if (-not $ConfirmCredentialChange) { throw 'No changes made. Use -ConfirmCredentialChange after confirming this operation.' }
if ($TargetDatabase -notin @('stagesync_finals_test', 'stagesync_db')) { throw 'Unsupported database.' }

$root = Split-Path -Parent $PSScriptRoot
[void][Reflection.Assembly]::LoadFrom((Join-Path $root 'StageSync\bin\MySql.Data.dll'))
[void][Reflection.Assembly]::LoadFrom((Join-Path $root 'StageSync\bin\BouncyCastle.Cryptography.dll'))
$cfg = [xml](Get-Content -LiteralPath (Join-Path $root 'StageSync\Web.config'))
$connectionString = ($cfg.configuration.connectionStrings.add | Where-Object { $_.name -eq $ConnectionName }).connectionString
if ([string]::IsNullOrWhiteSpace($connectionString)) { throw "Connection string '$ConnectionName' was not found." }

$approved = @{ admin = 'Super Admin'; manager = 'Admin' }
$username = Read-Host 'Enter admin or manager'
if (-not $approved.ContainsKey($username)) { throw 'Only the two authorized administrator accounts are allowed.' }
$expectedRole = $approved[$username]
$one = Read-Host 'New password (12-72 UTF-8 bytes)' -AsSecureString
$two = Read-Host 'Confirm new password' -AsSecureString
$ptr1 = [IntPtr]::Zero; $ptr2 = [IntPtr]::Zero; $connection = $null; $transaction = $null
try {
    $ptr1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($one)
    $ptr2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($two)
    $plain1 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr1)
    $plain2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr2)
    if ($plain1 -cne $plain2 -or [Text.Encoding]::UTF8.GetByteCount($plain1) -lt 12 -or [Text.Encoding]::UTF8.GetByteCount($plain1) -gt 72) { throw 'Passwords differ or do not meet the length requirement.' }
    $salt = New-Object byte[] 16; $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($salt) } finally { $rng.Dispose() }
    $chars = $plain1.ToCharArray()
    try { $passwordHash = [Org.BouncyCastle.Crypto.Generators.OpenBsdBCrypt]::Generate($chars, $salt, 12) } finally { [Array]::Clear($chars, 0, $chars.Length) }
    # Exercise the same OpenBsdBCrypt verifier used by ModulesController before any write.
    if (-not [Org.BouncyCastle.Crypto.Generators.OpenBsdBCrypt]::CheckPassword($passwordHash, $plain1.ToCharArray())) { throw 'Generated bcrypt hash failed application-compatible verification.' }

    $connection = New-Object MySql.Data.MySqlClient.MySqlConnection($connectionString)
    $connection.Open()
    if ($connection.Database -cne $TargetDatabase) { throw 'Connected database does not match the explicitly selected target.' }
    # Keep the database transaction short. The locked row is revalidated by ID and role
    # in the update below after the private backup has been written.
    $cmd = $connection.CreateCommand()
    $cmd.CommandText = 'SELECT adminID, username, passwordHash, role, roleID, createdAt, updatedAt FROM tbl_admins WHERE username=@username'
    [void]$cmd.Parameters.AddWithValue('@username', $username)
    $reader = $cmd.ExecuteReader()
    try {
        if (-not $reader.Read()) { throw 'Authorized administrator account was not found.' }
        $adminID = [int]$reader['adminID']; $actualName = [string]$reader['username']; $actualRole = [string]$reader['role']
        $snapshot = [ordered]@{ adminID=$adminID; username=$actualName; passwordHash=[string]$reader['passwordHash']; role=$actualRole; roleID=$reader['roleID']; createdAt=$reader['createdAt']; updatedAt=$reader['updatedAt'] }
    } finally { $reader.Dispose() }
    if ($actualName -cne $username -or $actualRole -cne $expectedRole) { throw 'Administrator identity or role did not match the approved account.' }

    # Backup only the affected administrator row. Build a private directory with an
    # explicit current-user-only DACL; fail closed on ACL or file verification errors.
    $backupDir = Join-Path $root 'Database\private-admin-reset-backups'
    if (-not (Test-Path -LiteralPath $backupDir)) { [void](New-Item -ItemType Directory -Path $backupDir) }
    $dirItem = Get-Item -LiteralPath $backupDir -Force
    if (-not $dirItem.PSIsContainer -or ($dirItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Backup path is not a regular directory.' }
    $backupPath = Join-Path $backupDir ("admin-{0}-{1}.json" -f $adminID, [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssZ'))
    $acl = Get-Acl -LiteralPath $backupDir
    $acl.SetAccessRuleProtection($true, $false)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $privateAcl = New-Object Security.AccessControl.DirectorySecurity
    $privateAcl.SetOwner([Security.Principal.NTAccount]$identity)
    $privateAcl.SetAccessRuleProtection($true, $false)
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    [void]$privateAcl.AddAccessRule($rule)
    Set-Acl -LiteralPath $backupDir -AclObject $privateAcl
    $backupJson = $snapshot | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($backupPath, $backupJson, (New-Object Text.UTF8Encoding($false)))
    $checkAcl = Get-Acl -LiteralPath $backupPath
    $allowed = @($checkAcl.Access | Where-Object { $_.AccessControlType -eq 'Allow' })
    if (-not (Test-Path -LiteralPath $backupPath) -or (Get-Item -LiteralPath $backupPath).Length -le 0 -or $allowed.Count -ne 1 -or $allowed[0].IdentityReference.Value -ne $identity -or $allowed[0].FileSystemRights -notmatch 'FullControl') { throw 'Private backup creation or ACL verification failed; no credential update performed.' }

    $transaction = $connection.BeginTransaction()

    $cmd = $connection.CreateCommand(); $cmd.Transaction = $transaction
    $cmd.CommandText = 'UPDATE tbl_admins SET passwordHash=@hash, updatedAt=UTC_TIMESTAMP() WHERE adminID=@id AND username=@username AND role=@role'
    [void]$cmd.Parameters.AddWithValue('@hash', $passwordHash); [void]$cmd.Parameters.AddWithValue('@id', $adminID); [void]$cmd.Parameters.AddWithValue('@username', $username); [void]$cmd.Parameters.AddWithValue('@role', $expectedRole)
    if ($cmd.ExecuteNonQuery() -ne 1) { throw 'Administrator update did not affect exactly one approved row.' }
    $cmd = $connection.CreateCommand(); $cmd.Transaction = $transaction
    $cmd.CommandText = 'UPDATE tbl_admin_sessions SET expiresAt=UTC_TIMESTAMP(), updatedAt=UTC_TIMESTAMP() WHERE adminID=@id AND expiresAt>UTC_TIMESTAMP()'
    [void]$cmd.Parameters.AddWithValue('@id', $adminID); [void]$cmd.ExecuteNonQuery()
    $transaction.Commit(); $transaction = $null
    Write-Host "Reset completed for $username in $TargetDatabase. Private backup saved; sessions expired. Run once for each approved account."
}
finally {
    if ($transaction) { try { $transaction.Rollback() } catch {} }
    if ($connection) { $connection.Dispose() }
    if ($ptr1 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr1) }
    if ($ptr2 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr2) }
    $plain1=$null; $plain2=$null; $passwordHash=$null
}
