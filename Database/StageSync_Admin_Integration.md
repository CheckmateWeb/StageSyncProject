# StageSync Admin Integration Notes

Dashboard UI is owned by the design partner. Integrate against these server endpoints only. Do not connect the browser directly to MariaDB.

## Authentication model

- HTTPS required for admin antiforgery token and login.
- Successful `AdminLogin` sets HttpOnly, Secure, SameSite=Strict cookie `StageSyncAdmin`.
- Session token stored hashed (SHA-256 digest) in `tbl_admin_sessions`.
- Password verification accepts bcrypt (`$2…`) or ASP.NET `Crypto` hashes.
- Existing restored admin hashes are unidentified 64-hex values; reset via `Reset-StageSyncAdmin.ps1` against `stagesync_finals_test` only unless separately approved for live.
- Login throttle: 10 attempts / IP / 15 minutes per process (in-memory).

## Role permissions (approved)

**Admin and Super Admin**

- Access Admin Dashboard
- Manage performers
- Manage stages and schedules
- Manage bookings
- Manage announcements
- Manage CMS content

**Super Admin only**

- Manage administrator accounts
- Assign administrator roles
- Manage system settings

Currently implemented authorized APIs: announcement CRUD, protected performer listing (`GetAccounts`), admin login/logout/session cookie. Other management APIs are not implemented yet — do not integrate against proposed endpoints as if they exist.

Role resolution uses `tbl_admin_roles.roleID` when present, with legacy `tbl_admins.role` retained for transition dual-write.

## Available endpoints

### `GET /Modules/PerformerTypes`

- Auth: none
- Response: `[{"typeID":1,"typeName":"Example"}]`

### `GET /Modules/PublishedAnnouncements`

- Auth: none
- Returns published rows only: `announcementID`, `title`, `message`, `createdAt`, `updatedAt`

### `POST /Modules/Register`

- Auth: antiforgery token from registration page
- Form fields: `username`, `firstname`, `middlename`, `lastname`, `email`, `contactno`, `password`, `performertype`, `__RequestVerificationToken`
- Success: `{ "message": "Registration completed." }`
- Validation failure: HTTP 400
- Duplicate username/email: HTTP 409
- Phone: `^09[0-9]{9}$` (11 digits, starts with 09)
- Length limits enforced server-side and mirrored in UI counters

### `GET /Modules/GetAccounts`

- Auth: administrator session cookie
- Unauthenticated: HTTP 401
- Returns performer list for dashboard use

### `GET /Modules/AdminAntiforgeryToken`

- HTTPS required
- Returns `{ "token": "..." }` and sets antiforgery cookie
- Include token as `__RequestVerificationToken` on POSTs; send cookies

### `POST /Modules/AdminLogin`

- HTTPS + antiforgery
- Form/JSON fields: `username`, `password`, `__RequestVerificationToken`
- Success: `{ "message": "Signed in.", "role": "Admin"|"Super Admin" }` + session cookie
- Invalid: HTTP 401
- Throttled: HTTP 429

### `POST /Modules/AdminLogout`

- Antiforgery required
- Expires server session and clears cookie
- Response: `{ "message": "Signed out." }`

### `GET /Modules/AdminAnnouncements`

- Auth: Admin or Super Admin session
- Returns all announcements (published and unpublished)

### `POST /Modules/SaveAnnouncement`

- Auth: Admin or Super Admin + antiforgery
- Fields: `announcementID` (`0` = create), `title` (1–100), `message` (optional, max 150), `isPublished`, `__RequestVerificationToken`
- Success: `{ "id": <id>, "message": "Announcement saved." }`

### `POST /Modules/DeleteAnnouncement`

- Auth: Admin or Super Admin + antiforgery
- Field: `id`
- Success: `{ "message": "Announcement deleted." }`

## Connection configuration

| Name | Database | Purpose |
|------|----------|---------|
| `DefaultConnection` | `stagesync_db` | Live (finals migration applied) |
| `TestConnection` | `stagesync_finals_test` | Isolated testing copy (retained) |
| `StageSync.DbConnection` appSetting | selects active connection | Currently `DefaultConnection` |

## Isolated administrator login verification

- The `admin` account in `stagesync_finals_test` completed a successful HTTPS login test through Visual Studio using the `TestConnection` configuration.
- Read-only verification confirmed a bcrypt-formatted password hash, the preserved `Super Admin` role, and no unexpired sessions immediately after reset. Sensitive values were not displayed.
- `StageSync.DbConnection` has since been restored to `DefaultConnection` (`stagesync_db`). No live password reset was performed as part of this test.

## Remaining limitations

- No Admin Dashboard pages in this backend package.
- No admin-account / role-assignment / system-settings HTTP APIs yet (Super Admin rules documented for when added).
- No stage/schedule/booking/CMS write APIs yet.
- Live admin credential reset still requires separate approval (hashes unchanged by migration).
