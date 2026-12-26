# StageSync

**StageSync — Reservation Management System**

*Command your show, cue by cue.*

StageSync is a web-based stage rental and reservation management system designed to simplify venue scheduling, performer registration, reservation processing, and administrative operations. Performers can request available stage schedules, while administrators manage reservations, stage rates, website content, and registered accounts through a centralized dashboard.

## Features

### Performer Portal

- Account registration with character limits and numeric-only contact number validation.
- Performer authentication and protected reservation pages.
- Stage selection with capacity and hourly rate information.
- Available future schedule selection and estimated rental cost calculation.
- Reservation submission for administrator approval.
- Personal reservation history and status tracking.
- Schedule request cancellation when switching stages, a 10-second request timeout, and retry handling.

### Admin Dashboard

| Module | Functionality |
| --- | --- |
| Operations Dashboard | Performer and reservation counts, weekly booking trends, approved booking estimates, and printable date-range reports. |
| Reservation System | Reservation review, approval, rejection, status filtering, and conflict prevention. |
| Stage Rates Management | Hourly rate updates and available or blocked schedule management. |
| Content Management | Editing and publishing supported Home, About, Contact, and Footer content. |
| Announcements | Creating, editing, publishing, and unpublishing announcements. |
| Performers | Protected performer directory, search, filtering, activation, and deactivation. |
| System & Admin Access | Administrator profile, directory, and authorized Super Admin account and role management. |

### Public Website

- Home, About, and Contact pages.
- Published announcements and supported CMS content.
- Registration and account-type-based login.
- Responsive interface with consistent StageSync branding.

## Technology Stack

| Component | Technology |
| --- | --- |
| Backend | C#, ASP.NET MVC (.NET Framework) |
| Frontend | AngularJS, Razor (.cshtml), HTML, CSS, JavaScript |
| UI framework | Materialize CSS and existing custom styles |
| Data access | Entity Framework |
| Database | MySQL / MariaDB |
| Database administration | HeidiSQL |
| Development environment | Visual Studio, IIS Express |
| Version control | Git and GitHub |

## System Workflow

1. A performer registers and signs in.
2. An administrator creates an available future stage schedule.
3. The performer selects a stage and schedule, enters event details and expected attendees, and reviews the estimated rental cost.
4. The system validates the request and stores it with **Pending** status.
5. An authorized administrator reviews and approves or rejects the request.
6. Approval revalidates capacity, availability, expiry, and booking conflicts before updating the reservation and schedule.
7. The performer views the updated reservation status in My Reservations.

## User Roles

| Role | Access |
| --- | --- |
| Visitor | Public pages, announcements, registration, and login. |
| Performer | Protected reservation page and personal reservation records. |
| Admin | Authorized operational dashboard functions. |
| Super Admin | Administrative operations and protected administrator account and role management. |

## Database Structure

The system uses 15 existing tables. Repeated role, type, and status values are represented through lookup tables.

| Table | Purpose |
| --- | --- |
| `tbl_admins` | Administrator accounts |
| `tbl_admin_roles` | Administrator role lookup |
| `tbl_admin_sessions` | Administrator session records |
| `tbl_performers` | Registered performer accounts |
| `tbl_performer_types` | Performer category lookup |
| `tbl_performer_statuses` | Performer account status lookup |
| `tbl_stages` | Stage information, capacity, and rates |
| `tbl_stage_statuses` | Stage status lookup |
| `tbl_stage_schedules` | Stage schedule and availability records |
| `tbl_schedule_statuses` | Schedule status lookup |
| `tbl_booking_requests` | Performer reservation requests |
| `tbl_booking_statuses` | Reservation status lookup |
| `tbl_announcements` | Website announcements |
| `tbl_cms_contents` | Supported website content |
| `tbl_system_settings` | System configuration records |

## Getting Started

### Prerequisites

- Visual Studio with ASP.NET and web development tooling and the .NET Framework targeting pack required by the solution.
- MySQL or MariaDB server.
- HeidiSQL or another compatible database client.
- Git.

### Local Installation

1. Clone this repository using its GitHub clone URL, or download the source code.
2. Open the StageSync solution (`.sln`) in Visual Studio.
3. Restore the project's NuGet packages.
4. Start the MySQL/MariaDB server and connect through HeidiSQL.
5. Create or prepare the `stagesync_db` database and import the project's supplied SQL scripts in dependency order. Do not overwrite an existing database without a backup.
6. Configure the existing `DefaultConnection` in `Web.config` with your local database connection details. Keep credentials private and verify the application selects the intended connection.
7. Build the solution and start the application using IIS Express over HTTPS.
8. Register a performer through the public registration page. Use an authorized administrator account to access the Admin Dashboard. Obtain administrator credentials through the project maintainers or the documented local credential setup process.
9. Create a future Available stage schedule through Stage Rates Management before testing performer reservations.

> Exact package versions, SQL script filenames, and local connection parameters should be checked against the repository and project configuration. Do not commit local credentials.

## Project Organization

```text
StageSync/
├── Controllers/
│   └── ModulesController.cs
├── Views/
│   ├── Modules/
│   │   ├── LogInPage.cshtml
│   │   ├── AdminPage.cshtml
│   │   └── ReservationPage.cshtml
│   └── Shared/
│       └── _StageSyncLayout.cshtml
├── Scripts/
│   └── StageSyncScripts/
│       ├── Controller.js
│       └── Service.js
└── Web.config
```

The tree highlights relevant application files rather than listing the entire repository. The repository also contains database implementation documentation under `Database/`, including `StageSync_Admin_Integration.md`.

## Security and Validation

- Separate administrator and performer authentication flows using their existing password hashing implementations.
- Administrator bcrypt password verification and performer ASP.NET Crypto password verification.
- Protected account directories and reservation operations.
- Server-side role, account status, stage capacity, schedule availability, and reservation validation.
- Transactional reservation approval and conflict checks.
- Server-side rental cost calculation; client-side estimates are informational.
- Encoded public CMS text bindings.
- No plaintext credentials, password hashes, session tokens, or private database backups should be committed.

## Schedule Loading Improvements

The reservation page uses database-filtered schedule retrieval and Entity Framework `AsNoTracking()` for read-only schedule queries. Switching stages clears the previous selection, cancels obsolete requests, and prevents stale responses from replacing current results. A 10-second timeout and retry control prevent stalled requests from leaving the interface indefinitely in a loading state.

Actual before-and-after response times have not yet been measured. No database schema or index changes were made for this optimization.

## Testing and Verification

Use the isolated `stagesync_finals_test` database with `TestConnection` for database-writing tests. Confirm the actual target before testing and restore `DefaultConnection` to `stagesync_db` afterward.

| Verification | Latest reported status |
| --- | --- |
| Application build | Passed |
| Razor view compilation | Passed |
| JavaScript syntax checks | Passed |
| `git diff --check` | Passed |
| Browser desktop/mobile checks | Pending final verification |
| Database-backed end-to-end workflows | Pending final verification |
| Schedule response-time measurements | Pending |

Recommended runtime checks include registration, both login flows, role authorization, schedule creation, reservation submission and approval/rejection, capacity and conflict validation, stage rate updates, CMS publishing, announcements, reports, and retry behavior.

## Known Limitations

- Approved booking estimates represent estimated rental values, not verified payments or collected revenue.
- The current schema does not support performer category rate matrices, administrator name/contact/status fields, or CMS draft/version history.
- Generic system settings are read-only because no editable setting contract is defined.
- Performer sessions use in-process ASP.NET session state and may expire when the application restarts.
- The existing MSB3247 assembly-version conflict warning remains; compilation has succeeded despite the warning.
- Runtime behavior and performance require final manual verification.

## Academic Project

StageSync was developed as a group web application project. The implementation preserves the group's existing ASP.NET MVC architecture, AngularJS coding conventions, frontend design, and normalized database structure.

---

**StageSync** — Command your show, cue by cue.
