# StageSync Database Changes

## Status

- Live database `stagesync_db` **has received** the approved finals migration (applied after isolated verification on `stagesync_finals_test`).
- `stagesync_finals_test` is retained as an isolated reference/test copy and was not deleted.
- Original administrator password hashes were **not** reset during live migration.

## Professor revisions covered

| # | Revision | Status |
|---|----------|--------|
| 2 | Announcement functionality | Implemented in application (public published list + authorized CRUD) |
| 3 | Dedicated administrator account table | `tbl_admins` (+ `tbl_admin_roles`) |
| 4 | Normalize repetitive values | Lookup tables for roles and justified statuses |
| 5 | Appropriate DATETIME types | Existing DATETIME/DATE/TIME retained; defaults added for future rows |
| 8 | Remove DBTest | Confirmed absent from codebase |
| 9 | Character counters / length limits | Registration UI + server validation |
| 10 | Numeric-only phone input | UI sanitize + server `^09[0-9]{9}$` |

## Final table list (post-migration)

1. `tbl_admin_roles`
2. `tbl_admins`
3. `tbl_admin_sessions`
4. `tbl_announcements`
5. `tbl_booking_statuses`
6. `tbl_booking_requests`
7. `tbl_cms_contents`
8. `tbl_performer_statuses`
9. `tbl_performer_types`
10. `tbl_performers`
11. `tbl_schedule_statuses`
12. `tbl_stage_statuses`
13. `tbl_stages`
14. `tbl_stage_schedules`
15. `tbl_system_settings`

## Lookup values (verified from live data; no invented values)

- Admin roles: `Admin`, `Super Admin`
- Performer statuses: `Active`, `Inactive`
- Booking statuses: `Pending`, `Approved`, `Rejected`, `Cancelled`
- Schedule statuses: `Available`, `Blocked`, `Booked`
- Stage statuses: `Open` only

Legacy string columns (`role`, `status`) are retained during transition. Nullable `roleID` / `statusID` foreign keys were added and backfilled.

## Timestamp defaults

Future inserts receive `CURRENT_TIMESTAMP` defaults on `createdAt` / `updatedAt` (with `ON UPDATE` where appropriate). Historical `NULL` timestamps are preserved and were not invented.

## Phone policy

- New registrations / contact changes: exactly 11 digits, begins with `09`, regex `^09[0-9]{9}$`, stored as `VARCHAR`.
- Existing performer contact numbers that fail the new rule are **preserved**.
- No database-wide phone `CHECK` constraint in this migration.

## HeidiSQL — private backup

1. Open HeidiSQL and connect to MariaDB.
2. Right-click `stagesync_db` → Export database as SQL.
3. Include structure + data.
4. Save the file **outside** the repository (private folder). The export contains credentials and personal records and must never be submitted.
5. Verify recovery by restoring into an isolated database (for example `stagesync_finals_test`), not over live.

## HeidiSQL — apply migration (after approval only)

1. Confirm a verified private backup exists and restores successfully.
2. Open `Database/StageSync_Finals_Migration.sql`.
3. In HeidiSQL, select the intended database in the database dropdown.
4. Confirm `SELECT DATABASE();` returns the intended name before Section B.
5. Execute sections A → E individually. Stop if any unexpected/unmapped count is nonzero.
6. Run Section E postflight; all unmapped/mismatched counts must be `0`.
7. Do **not** run against `stagesync_db` until separately approved.
8. Do **not** modify the database named `test`.

## Administrator password reset

Existing administrator hashes in the restored data are 64-character hex values (not bcrypt `$2…` and not ASP.NET `Crypto` format). Application login accepts:

- OpenBSD bcrypt (`$2…`) via BouncyCastle `OpenBsdBCrypt`
- ASP.NET `Crypto.VerifyHashedPassword`

`Database/Reset-StageSyncAdmin.ps1` generates bcrypt and matches the verifier.

Authorized test reset only:

```powershell
powershell -NoProfile -File .\Database\Reset-StageSyncAdmin.ps1 -ConfirmCredentialChange -TargetDatabase stagesync_finals_test -ConnectionName TestConnection
```

- Requires built `StageSync\bin\MySql.Data.dll` and `BouncyCastle.Cryptography.dll`.
- Prompts securely for username and password (12–72 UTF-8 bytes).
- Verifies the active database name before writing.
- Refuses `stagesync_db` and `test`.
- Do **not** reset live `stagesync_db` credentials without separate approval.

## Application connection for testing

`Web.config`:

- `DefaultConnection` → `stagesync_db` (live; unchanged)
- `TestConnection` → `stagesync_finals_test`
- `StageSync.DbConnection` currently `DefaultConnection` (`stagesync_db`). An isolated HTTPS login test for `admin` succeeded through Visual Studio with `TestConnection`; the selector was then restored. Live administrator passwords remain for manual reset through PowerShell.

## Deliverable files

- `Database/StageSync_Finals_Migration.sql` — migration with prechecks/postchecks
- `Database/StageSync_Final_Database.sql` — final schema + lookup seeds (no private data)
- `Database/StageSync_Database_Changes.md` — this file
- `Database/StageSync_Admin_Integration.md` — endpoints and auth
- `Database/Reset-StageSyncAdmin.ps1` — approved local reset tool

## Remaining limitations

- Existing live admin passwords remain unverified/unusable until an approved reset (still required separately).
- Process-local login throttle (10 / 15 minutes / IP) is not shared across servers.
- Admin Dashboard UI is out of scope (partner).
- Performer/stage/schedule/booking/CMS/settings management APIs beyond current endpoints are not implemented.
- Phone `CHECK` deferred because existing values fail the new policy.
- `StageSync.DbConnection` now uses `DefaultConnection` → `stagesync_db`.
