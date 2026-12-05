# Architecture

EndosoFlow has three moving parts: a Go API, a PostgreSQL database and two React sites that talk to the API.
Files live in object storage and email goes out through a small Google Apps Script.

```
 Staff site (apps/web)      Customer portal (apps/portal)
        │                              │
        └──────────── /api/v1 ─────────┘
                        │
                  Go API (backend/cmd/api)
        ┌───────────┬───┴────┬──────────────┐
        │           │        │              │
   PostgreSQL   Cloudflare   Google       Codart
   (all state)      R2       Apps Script  (DNI / RUC)
                (files)      (email)
```

## Backend

The backend is a single Go module named `endosoflow` in `backend/`. `cmd/api/main.go` loads the configuration,
connects to the database, builds every module's service and handler, wires them into a chi router and starts the
HTTP server and the background jobs. It shuts down gracefully on `SIGINT` and `SIGTERM`.

### Modules

Each business area is a package under `backend/internal/`, usually split into the same files: `handler.go`
(HTTP), `service.go` (rules), `repository.go` (SQL) and `types.go`.

| Package          | Responsibility                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `auth`           | Employee and customer sign-in, JWT access tokens, refresh cookies, activation and reset links, lockout, access log          |
| `staff`          | Employees: create, edit, deactivate, role changes, profile pictures                                                         |
| `customers`      | Customers, the "does this customer exist" lookup, identity lookup through Codart                                            |
| `catalog`        | Vehicle models, versions, colors and their images                                                                           |
| `sales`          | The sale register: create, edit notes, cancel, reopen, reassign, history, workspace list                                    |
| `tasks`          | The task engine: the 13-step sequence, state machine, per-task validation, milestones and SLA bookkeeping                   |
| `documents`      | Document slots, uploads, download links, file type checks                                                                   |
| `dashboard`      | Read-only BI queries over what the other modules recorded                                                                   |
| `portal`         | The customer portal's read API, composed from other modules' customer views                                                 |
| `notifications`  | Email outbox, templates and the dispatcher                                                                                  |
| `audit`          | Audit log writer                                                                                                            |
| `storagecleanup` | Retry of file deletions that failed the first time                                                                          |
| `adapters/`      | Integrations: `codart`, `mail`, `storage` (R2 and local)                                                                    |
| `platform/`      | Shared plumbing: `config`, `database`, `logging`, `httpx` (middleware, error responses), `apperr`, `health`, `ids`, `money` |
| `testkit`        | Helpers for tests that need a database                                                                                      |

Modules depend on each other through small interfaces instead of importing each other's internals. For example,
the `sales` package provides a `Gate` that the `tasks` and `documents` modules use to reach a sale, and the
`documents` module tells the task engine which required files are still missing.

### Request pipeline

Every request passes through the middleware in `cmd/api/router.go`: request ID, panic recovery, access log and
security headers. Routes are mounted under `/api/v1`; unknown routes and methods return the same JSON error
shape as everything else. Each module mounts its own routes and applies its own role checks (`RequireRoles`).

Errors are `apperr` values with a stable machine-readable code (for example `ROUTE_NOT_FOUND`) and a Spanish
message for the user. Field-level validation errors are returned with the field name and a code.

### Authentication

- Employees and customers have separate accounts, tokens and cookies. A customer token is rejected by staff
  endpoints and an employee token is rejected by portal endpoints.
- The access token is a short-lived JWT (15 minutes) sent as a `Bearer` header. The refresh token is an
  `HttpOnly` cookie (`ef_employee_refresh` or `ef_customer_refresh`) that is rotated on every refresh.
  Cookie-backed calls must also send `X-Requested-With: EndosoFlow` as a CSRF guard.
- A refresh session lasts 12 hours, or 30 days (sliding, with a 90-day cap) when the user asks to stay signed in.
- The employee's **role is read from the database on every request**, so deactivations and role changes apply
  immediately.
- Five failed sign-ins within 15 minutes lock the account for 15 minutes.
- Accounts are created without a password. The user receives an activation link (valid 72 hours) and sets their
  own password. Password reset links last one hour, with at most one reset email per minute per account.

### Money

Amounts are USD, handled as whole cents in Go and sent over the API as strings with two decimals (`"1250.50"`).
They are never floating-point numbers. The database stores them as `numeric(12,2)`.

### Files and storage

There are three stores, each with its own bucket and its own access key, so that one leaked key cannot read
private files:

| Store     | Visibility | Holds                                                                                                                 |
| --------- | ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Catalog   | Public     | Vehicle images, loaded directly by the browser                                                                        |
| Documents | Private    | The files attached to sale tasks, reachable only through short-lived signed links issued after a role and scope check |
| Avatars   | Private    | Employee profile pictures                                                                                             |

With Cloudflare R2 configured, the stores use it. In `local` and `test` environments without R2, everything is
kept in a local folder served at `/media` (public, for development only). In any other environment without R2,
uploads fail with an explicit error instead of falling back to something insecure.

When a sale, document or image is removed, the file deletion is queued in the database (`storage_deletions`) so
a failed deletion is retried instead of leaving orphaned files.

### Email and notifications

Modules do not send email directly. They write a row to the notification outbox inside the same transaction as
the change that caused it. A background **dispatcher** reads the queue and sends the messages, immediately when
woken by a new notification and otherwise every `MAIL_DISPATCH_INTERVAL`.

Delivery goes through the Google Apps Script web app in `backend/apps-script/`, which only delivers what the
backend asks for. Requests are signed with an HMAC (`MAIL_APPS_SCRIPT_HMAC_SECRET`). Behavior by environment:

- With `MAIL_APPS_SCRIPT_URL` set, mail is sent. If `MAIL_ALLOWED_RECIPIENTS` is set, nothing goes to anyone
  outside that list (required in staging so a test environment can never email real customers).
- In `local` and `test` without a URL, emails are written to the log so links can be copied from there.
- Elsewhere without a URL, notifications wait in the queue.

A message that fails for a temporary reason is retried after 5 minutes, 15 minutes, 1 hour and 3 hours, and is
marked `failed` after 5 attempts. A message the script says can never work (for example an invalid address) is
marked `failed` at once. If the daily quota of the sending Gmail account runs out (about 100 messages a day on a
free account), the queue pauses and the messages wait. See
[`backend/apps-script/README.md`](../backend/apps-script/README.md) for how to deploy the script.

`make email-preview` renders every template to HTML files in `backend/tmp/email-previews`.

### Background jobs

Two jobs run inside the API process and stop gracefully with it:

1. The notification dispatcher described above.
2. The storage retry, which every 10 minutes tries again the file deletions that failed.

## Database

PostgreSQL holds all application state. The schema is managed by goose migrations in `backend/db/migrations/`:

| Migration | Contents                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------- |
| `0001`    | Extensions and enum types                                                                         |
| `0002`    | Reference tables: milestone and task definitions, document slots                                  |
| `0003`    | People: employees and customers                                                                   |
| `0004`    | Catalog: models, versions, colors, images                                                         |
| `0005`    | Authentication: refresh tokens, account tokens, access logs                                       |
| `0006`    | Sales: sale registers, task instances, financials, due diligence, payments, invoices, fulfillment |
| `0007`    | Documents and storage deletions                                                                   |
| `0008`    | Audit logs, notification outbox, lookup logs                                                      |
| `0009`    | Views (current task, milestones, SLA state, selectable catalog, task eligibility)                 |
| `0010`    | Triggers                                                                                          |
| `0011`    | Row-level security                                                                                |
| `0012`    | Seed of the reference data (the Spanish task and milestone texts)                                 |

Important rules are enforced **in the database**, not only in Go, so they hold even if code has a bug:

- Completed tasks must form a prefix of the sequence and at most one task can be in progress (task sequence
  guard).
- A sale's customer, vehicle (with their name and price snapshots), temperature and creator never change after
  creation, and every sale always has exactly 13 tasks and its three one-to-one detail rows (checked at commit).
- `audit_logs` and `access_logs` are append-only.
- A catalog model must be complete (a version, a color and a main image).
- The last active System Admin cannot be removed.
- Row-level security is enabled on every table with no policies, so only the backend connection (which bypasses
  it) can read data. This is defense in depth for hosts such as Supabase whose automatic APIs must never expose
  these tables.

`backend/db/verify/constraints.sql` checks these rules inside a transaction that is rolled back. Run it with
`make db-verify`.

## Frontend

`frontend/` is an npm workspace with two apps and two shared packages.

| Workspace      | Package              | Description                                                                                                                                         |
| -------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`     | `@endosoflow/web`    | Staff site: dashboard, sales, customers, catalog, staff, profile                                                                                    |
| `apps/portal`  | `@endosoflow/portal` | Customer portal: my sales, sale detail, account                                                                                                     |
| `packages/api` | `@endosoflow/api`    | HTTP client core (token handling, automatic refresh, error type), query helpers, and TypeScript types **generated from `backend/api/openapi.yaml`** |
| `packages/ui`  | `@endosoflow/ui`     | Design system: tokens, CSS, components (modal, tabs, toasts, fields...), hooks and formatters                                                       |

Both apps are organized by feature (`src/features/<name>`), with shared code in `src/shared` and routing and
layout in `src/app`. Server data is fetched and cached with TanStack Query. Pages are lazy-loaded. Routes
restricted by role (for example `/staff`, System Admin only) use a `RequireRole` guard, and the navigation hides
what the current role cannot open. The backend still enforces every permission.

The two sites run separately and keep separate sessions: a staff session never exists on the customers' site
and vice versa. Both call the API through the relative path `/api/v1`. In development Vite proxies `/api` and
`/media` to the backend. In production the same-origin path can be provided by a rewrite rule, which keeps the
refresh cookie first-party.

### Keeping the types in sync

The OpenAPI file is the contract between backend and frontend:

- A Go test (`TestRoutesMatchTheOpenAPIContract`) fails if the router serves a route the file does not describe,
  or the file describes a route the router does not serve.
- `npm run api:types` regenerates `packages/api/src/schema.d.ts` from the file, and `npm run api:types:check`
  fails if the generated file is out of date.
