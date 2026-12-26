# StageSync Admin Integration Notes

Dashboard UI is owned by the design partner. Integrate against these server endpoints only. Do not connect the browser directly to MariaDB.

## Authentication model

- HTTPS required for admin antiforgery token and login.
- Successful `AdminLogin` sets HttpOnly, Secure, SameSite=Strict cookie `StageSyncAdmin`.
- Session token stored hashed (SHA-256 digest) in `tbl_admin_sessions`.
- Administrator password verification accepts bcrypt (`$2...`) or ASP.NET Crypto hashes. Performer registration and login use ASP.NET Crypto hashes.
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

Authorized APIs include protected performer listing/status management, stage rate and schedule management, reservation review, dashboard summary, and announcement create/edit/publish. See the Finals implementation update below for current routes and remaining gaps.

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

## Finals implementation update

- `GET /Modules/AdminPage` is protected by the existing administrator session and renders the classmate-owned `Views/Shared/AdminPanel.cshtml` through `Views/Modules/AdminPage.cshtml`.
- `POST /Modules/PerformerLogin` verifies the registered ASP.NET `Crypto.HashPassword` format, checks the performer status lookup, and uses the HTTPS-only ASP.NET session cookie. The login page has an explicit account-type selector; `/Modules/AdminLogin` remains the administrator path and retains bcrypt verification.
- `GET /Modules/ReservationPage` and performer reservation endpoints require an active performer session. Available schedule slots come from existing `tbl_stage_schedules` rows. A reservation uses an existing Available slot, stores a Pending booking, and calculates its estimate from the database hourly rate.
- `GET /Modules/AdminReservations` and `POST /Modules/ProcessReservation` expose reservation review. Approval atomically changes an Available schedule to Booked before saving the booking decision. Rejection retains the slot's current availability.
- `GET /Modules/AdminStages`, `POST /Modules/UpdateStageRate`, and `POST /Modules/CreateStageSchedule` provide stage rates and schedule availability controls using existing tables and lookup values.
- `POST /Modules/SetPerformerStatus` activates or deactivates performers. `GET /Modules/AdminDashboardSummary` returns database counts and an approved booking estimate (not proof of payment).
- `GET /Modules/AdminAnnouncements` and `POST /Modules/SaveAnnouncement` are connected to the dashboard editor. Published content is loaded on Home using AngularJS text interpolation.
- The Registered Accounts directory has been removed from the public registration view and remains protected in the dashboard.
- No schema migration was added. `DefaultConnection` remains selected. Admin and performer password hashes are not reset or rewritten by these changes.

## Admin dashboard integration update

- The partner's existing dashboard structure and sidebar remain in place. The operations view now loads actual performer/reservation counts, pending count, approved booking estimate, an eight-week booking creation trend, and approved estimate grouped by stage through `AdminDashboardSummary`.
- The estimate report uses approved reservations and schedule date range from `AdminEstimateReport`. It prints reservation reference, performer/event, stage, date/time, and estimate. Labels explicitly state that estimates do not establish collected payment.
- Admin reservation rows include performer type and status. Date-only values and formatted `h:mm tt` strings are now returned from the MVC action so the browser does not render `TimeSpan` objects as `[object Object]` or shift DATE values through UTC parsing. Approval uses a stage-row transaction lock, rechecks pending/available/open/future/capacity conditions and overlapping approved reservations, then updates schedule and booking. Rejection only changes the booking.
- Stage rate edits and schedule creation/listing use existing stage and schedule tables/lookups. Schedule creation rejects invalid/past/overlapping slots. Existing booking estimates remain stored when a stage's current hourly rate changes.
- Performer status and announcement operations remain connected. Announcement fields enforce the existing 100/150 character limits and use duplicate-submit protection. Published announcements are exposed publicly; drafts are not.
- CMS text uses the existing `tbl_cms_contents` page/key/value fields. Supported Home, About, Contact, and Footer values load into the editor and save as text; public pages use encoded text bindings and retain their existing text as fallback. Saving a supported value makes it public because the current schema has no draft/version/publish-state field. Empty editor fields are skipped to avoid erasing saved content.
- The System & Admin Access area now reads the logged-in administrator profile, permitted non-sensitive settings, administrator directory, and roles. Super Admin-only account creation and role assignment use the existing `tbl_admins`/`tbl_admin_roles` tables and bcrypt hash implementation; backend checks protect these actions and guard demotion of the last Super Admin.
- Dashboard CSS now aligns four statistics cards on wide screens, provides responsive grids and controlled table overflow, styles statuses and schedule forms, and includes a report-only print layout.

## Remaining limitations and manual verification

- The schema supports no administrator full name, email, phone, active flag, or session listing fields in `tbl_admins`; these cannot be shown or managed. `tbl_system_settings` has generic key/value rows but no defined setting contract in the application, so values are read-only and filtered for sensitive-looking keys. No arbitrary setting editor was added.
- The schema has no performer category pricing matrix, rental packages, payment records, CMS draft/version field, or announcement-specific draft history. No values or payment records are fabricated. Current stage hourly rates and `isPublished` announcements remain supported.
- Performer sessions use the existing application session flow; there is no performer-session table for durable database-backed sessions. Stage schedule rows are created and listed, but no schedule edit/delete operation was added because changing an existing row could invalidate a booking.
- Build and Razor verification completed: `msbuild StageSync/StageSync.csproj /t:Build /p:Configuration=Debug /p:MvcBuildViews=true /m /verbosity:minimal` succeeded. `node --check` succeeded for `AdminPanel.js`, `Controller.js`, and `Service.js`; `git diff --check` reported no whitespace errors. MSBuild still reports the existing MSB3247 assembly-version conflict.
- No database-write or browser tests were executed in this pass. Manual Visual Studio checks against `stagesync_finals_test` remain required for stage creation, reservation approval/rejection and collision cases, rate changes, announcements/CMS, performer status, administrator creation/roles, report output, and desktop/mobile presentation. `DefaultConnection` remains selected for `stagesync_db`.

## Professor revision checklist (code inspection)

1. Latest redesigned public pages and shared layout retained; no redesign edits were made.
2. Announcement editor and published Home listing connected to existing announcement rows.
3. One `tbl_admins` table and `tbl_admin_roles` lookup retained.
4. Existing role and status lookups are used; no replacement lookups added.
5. Existing `DATE`, `TIME`, and `DATETIME` schema fields retained; new writes set timestamps.
6. MVC navigation continues to use controller actions and `Url.Action` links.
7. `Views/_ViewStart.cshtml` still selects the StageSync layout for standard views; dashboard intentionally uses its existing standalone design.
8. No DBTest controller or route was found in the reviewed MVC files.
9. Registration maximum lengths and counters retained; backend limits remain enforced.
10. Contact number remains a string and server validation requires `09` plus nine digits.
