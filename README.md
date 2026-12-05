# EndosoFlow

EndosoFlow is the sales-tracking platform built for **Grupo Pana**. It follows every vehicle sale through a fixed
13-task process, from the first quotation to the final delivery, and gives customers a portal where they can
follow their own purchase and download their documents.

It replaces the earlier Power Apps + Power BI setup with a single application made of a Go API, a PostgreSQL
database and two React sites.

> The interface and the emails are in Spanish. The code, comments and documentation are in English.

![System architecture](docs/diagrams/en/01-architecture.png)

## What it does

- **Sales workspace.** Each sale moves through 13 ordered tasks grouped into 6 milestones. Only one task is in
  progress at a time, each task has its own data form and required documents, and deadlines (SLAs) are tracked
  per task.
- **Customers.** Diplomats, embassies, Catholic and non-Catholic religious entities, and international
  organizations. Names can be filled in automatically from a DNI or RUC through the Codart service.
- **Vehicle catalog.** Models, versions and colors with photos, which the sale form picks from.
- **Documents.** Files are attached to document slots of each task (PDF or Excel, up to 10 MB) and downloaded
  through short-lived signed links.
- **Customer portal.** A separate site where customers sign in to see the progress of their purchases and
  download the documents shared with them.
- **BI dashboard.** Summary, process, market, finance, advisors and system views, built from what the sales
  already recorded.
- **Staff management.** System Admins create employees, who receive an activation link by email.
- **Notifications.** Emails for account activation, password reset, sale milestones, reassignments and SLA
  warnings, queued in the database and sent in the background.
- **Audit trail.** Sale changes and sign-in activity are logged in append-only tables.

## Roles

| Role            | What they can do                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `system_admin`  | Everything, including managing employees, deleting records that have no history, and the system dashboard tab.                 |
| `sales_manager` | Sees all sales and customers, manages the catalog, reassigns, restarts and reopens tasks, and sees the advisors dashboard tab. |
| `sales_advisor` | Works on their own sales and the customers linked to them.                                                                     |
| Customer        | Signs in to the portal and sees only their own purchases.                                                                      |

## Tech stack

| Layer                    | Technology                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| API                      | Go 1.26, [chi](https://github.com/go-chi/chi) router, [pgx](https://github.com/jackc/pgx), JWT access tokens with refresh cookies |
| Database                 | PostgreSQL (CI runs 17), migrations with [goose](https://github.com/pressly/goose)                                                |
| Staff site and portal    | React 18, TypeScript, Vite, React Router, TanStack Query, Recharts (dashboard)                                                    |
| Shared frontend packages | `@endosoflow/api` (types generated from the OpenAPI contract) and `@endosoflow/ui` (design system)                                |
| File storage             | Cloudflare R2 in deployed environments, a local folder in development                                                             |
| Email                    | Google Apps Script web app, signed with HMAC                                                                                      |
| Name lookup              | Codart API (DNI and RUC)                                                                                                          |
| CI                       | GitHub Actions                                                                                                                    |

## Repository layout

```
.
├── Makefile                 Developer commands (run `make help`)
├── backend/
│   ├── api/openapi.yaml     The API contract
│   ├── apps-script/         Google Apps Script that delivers email
│   ├── cmd/
│   │   ├── api/             The HTTP server
│   │   ├── bootstrap-admin/ Creates the first System Admin
│   │   ├── seed/            Fills a database with a realistic demo history
│   │   └── email-preview/   Renders every email template to HTML files
│   ├── db/
│   │   ├── migrations/      goose migrations (schema, triggers, reference data)
│   │   └── verify/          SQL checks of the database rules
│   └── internal/            Modules: auth, staff, customers, catalog, sales, tasks,
│                            documents, dashboard, portal, notifications, audit...
├── frontend/
│   ├── apps/web/            Staff site (port 5173)
│   ├── apps/portal/         Customer portal (port 5174)
│   └── packages/            Shared `api` and `ui` packages
├── docs/                    Documentation
└── .github/workflows/       CI
```

## Quick start

### Requirements

- Go (version in `backend/go.mod`)
- Node.js 20 or newer
- PostgreSQL with `createdb`, `dropdb` and `psql` on your path
- [goose](https://github.com/pressly/goose): `go install github.com/pressly/goose/v3/cmd/goose@latest`
- `make`

### 1. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`: set `DATABASE_URL` and `TEST_DATABASE_URL` for your local PostgreSQL, and replace
`JWT_SECRET` with your own value (at least 32 characters, for example `openssl rand -base64 48`). Everything
else can stay empty for local development. See [docs/configuration.md](docs/configuration.md).

### 2. Create the databases and run the migrations

```bash
make db-create
make migrate-up
```

### 3. Create the first admin, or load demo data

```bash
# Option A: demo data (employees, customers, catalog and about 70 sales)
make seed

# Option B: only the first System Admin; the activation link is printed in the terminal
make bootstrap-admin ARGS="-doc-number 10000001 -first-name Ada -last-name Admin -gender F -phone 999111222 -email ada@example.com -birthdate 1990-01-01 -hire-date 2026-01-01"
```

With the seed, every account uses the password `Demo-12345!`. The staff accounts sign in with their document
number, for example `40123001` (System Admin), `40123002` (manager) and `40123003` (advisor).

### 4. Run the API

```bash
make run          # http://localhost:8080, health check at /api/v1/health
```

Without mail settings, emails are written to the API log so you can copy activation and reset links from there.

### 5. Run the frontends

```bash
cd frontend
npm install
npm run dev:web      # staff site   http://localhost:5173
npm run dev:portal   # customer site http://localhost:5174
```

Both sites proxy `/api` and `/media` to the API on `http://localhost:8080`.

## Documentation

| Document                                       | Contents                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [docs/architecture.md](docs/architecture.md)   | How the backend, database, frontend and background jobs fit together                           |
| [docs/sales-process.md](docs/sales-process.md) | The 13 tasks, milestones, SLAs, sale states and permissions                                    |
| [docs/api.md](docs/api.md)                     | Authentication and an overview of the API endpoints                                            |
| [docs/configuration.md](docs/configuration.md) | Every environment variable, by group                                                           |
| [docs/development.md](docs/development.md)     | Make commands, tests, CI, the seed tool and conventions                                        |
| [docs/deployment.md](docs/deployment.md)       | How the app is deployed on Render, environment variables, first deployment and troubleshooting |

The full API contract is in [`backend/api/openapi.yaml`](backend/api/openapi.yaml).
