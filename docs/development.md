# Development guide

How to work on EndosoFlow day to day: commands, tests, the demo data, migrations and CI.

## Prerequisites

- Go (the version in `backend/go.mod`)
- Node.js 20 or newer and npm
- PostgreSQL, with `createdb`, `dropdb` and `psql` available
- [goose](https://github.com/pressly/goose): `go install github.com/pressly/goose/v3/cmd/goose@latest`
- `make`

Setup is described in the [README](../README.md#quick-start) and the variables in
[configuration.md](configuration.md).

## Make commands

Run `make help` for the list. All commands are run from the repository root and load `backend/.env`.

| Command                           | What it does                                                |
| --------------------------------- | ----------------------------------------------------------- |
| `make db-create`                  | Create the dev and test databases                           |
| `make db-drop`                    | Drop both databases                                         |
| `make migrate-up`                 | Apply all migrations to the dev database                    |
| `make migrate-status`             | Show which migrations are applied                           |
| `make db-reset`                   | Drop and recreate the dev database, then migrate            |
| `make db-verify`                  | Rebuild the **test** database and run the SQL rule checks   |
| `make tidy`                       | Download Go dependencies and update `go.mod` and `go.sum`   |
| `make fmt`                        | Format the Go code (run before committing)                  |
| `make build`                      | Compile the backend                                         |
| `make vet`                        | Run `go vet`                                                |
| `make test`                       | Run the Go tests (run `make db-verify` once first)          |
| `make run`                        | Start the API on `http://localhost:8080`                    |
| `make bootstrap-admin ARGS="..."` | Create the first System Admin                               |
| `make seed ARGS="..."`            | Fill the database with a realistic history                  |
| `make email-preview`              | Render every email template to `backend/tmp/email-previews` |

## Running the app locally

Use three terminals:

```bash
make run                         # API          http://localhost:8080
cd frontend && npm run dev:web   # staff site   http://localhost:5173
cd frontend && npm run dev:portal  # portal     http://localhost:5174
```

The Vite dev servers proxy `/api` and `/media` to the API, so no CORS setup is needed. Without mail settings the
API writes emails to its log, which is where to find activation and password reset links.

## Tests

### Backend

```bash
make db-verify   # once, and after changing migrations: builds the test database
make test        # go test ./...
```

Tests that need PostgreSQL read `TEST_DATABASE_URL` and are **skipped** when it is not set, so a green run
without it proves less than it seems. Shared fixtures live in `backend/internal/testkit`.

Notable tests:

- `TestRoutesMatchTheOpenAPIContract` (in `cmd/api`) fails when the router and `backend/api/openapi.yaml`
  disagree.
- `backend/db/verify/constraints.sql` (through `make db-verify`) checks the rules enforced by the database:
  task order, immutable columns, append-only logs, catalog completeness and the last-admin guard.
- The tests in `internal/adapters/mail` run the real `Code.gs` inside a small Apps Script emulator. They are
  skipped when `node` is not installed.

### Frontend

From `frontend/`:

```bash
npm run check        # typecheck + lint + format check + tests (run before committing)
npm run test         # unit and component tests (Vitest, Testing Library)
npm run typecheck
npm run lint         # or lint:fix
npm run format       # Prettier
```

The staff app also has integration tests that run against a live backend with seeded data:

```bash
make seed                              # once, with the API running
cd frontend && npm run test:integration -w @endosoflow/web
```

They sign in with the seed accounts and use the defaults declared in `apps/web/package.json`
(`INTEGRATION_ADMIN`, `INTEGRATION_MANAGER`, `INTEGRATION_ADVISOR`, `INTEGRATION_PASSWORD`).

## Demo data (seed)

`make seed` creates employees, customers, a vehicle catalog with pictures, and a believable history of sales, so
every screen (the dashboard above all) has something to show.

```bash
make seed                              # 72 sales over the last 210 days
make seed ARGS="-list-images"          # where each vehicle picture goes and which exist
make seed ARGS="-sales 120 -days 300"  # a bigger history
```

- It drives the same services as the API, so validation, audit trail and files are real. A simulated clock
  moves through each sale's story, so late, approaching and stalled tasks come from the actual SLA arithmetic.
- It refuses to run when `ENV=production`, asks for `-yes` in staging, and refuses a second run on the same
  database. Reset first with `make db-reset`.
- Every account uses the password `Demo-12345!` (change it with `-password`). Employees sign in with their
  document number: `40123001` and `40123009` (System Admins), `40123002` (manager) and `40123003` to `40123007`
  (advisors; `40123008` is an advisor who left, so his account is inactive). Customers sign in to the portal
  with their document type and number, for example `RUC 20601000011`. The run prints the full list.
- Real photos of vehicles go in `backend/cmd/seed/assets/vehicles/<model>/<color>/<viewpoint>.jpg`. Missing ones
  get a generated placeholder, or the run fails with `-require-photos`.
- To create accounts for real people as System Admins, copy `assets/staff.example.json` to
  `assets/staff.local.json` and fill it in. That file and the avatars are git-ignored.

More detail is in [`backend/cmd/seed/README.md`](../backend/cmd/seed/README.md).

## Creating the first admin without the seed

```bash
make bootstrap-admin ARGS="-doc-number 10000001 -first-name Ada -last-name Admin -gender F -phone 999111222 -email ada@example.com -birthdate 1990-01-01 -hire-date 2026-01-01"
```

It refuses to run if an active System Admin already exists and prints the activation link. Open it to set the
password.

## Database migrations

- Migrations are plain SQL files in `backend/db/migrations/`, numbered `NNNN_name.sql`, applied with goose.
  They only have an `Up` section; to undo a change, write a new migration.
- Put each rule where it belongs: declarative constraints first, and a trigger only when a constraint cannot
  express it (the existing triggers raise custom error codes `EF001` to `EF006` that the backend maps to stable
  errors).
- Every new table needs row-level security enabled, like the existing ones (see migration `0011`).
- After changing the schema, run `make db-verify`, and add a check to `backend/db/verify/constraints.sql` when
  you add a rule the database enforces.

## Changing the API

1. Change the handler, service and repository in the module's package under `backend/internal/`.
2. Update `backend/api/openapi.yaml`.
3. Run `make test`. The contract test fails if the file and the router disagree.
4. From `frontend/`, run `npm run api:types` to regenerate `packages/api/src/schema.d.ts`. `npm run api:types:check`
   verifies that the generated file is up to date.

## Conventions

- Go code is formatted with `gofmt` (`make fmt`); CI rejects unformatted code and runs `go vet`.
- Modules talk to each other through small interfaces declared where they are used, not by importing internals.
- Money is whole cents in Go and a two-decimal string in JSON. Never use floating-point numbers for amounts.
- The user-facing text (interface, emails, error `message`) is Spanish. Error `code` values, code and comments
  are English.
- Frontend code is organized by feature. Shared components belong in `packages/ui`; API types and the HTTP
  client belong in `packages/api`.

## Continuous integration

![CI/CD and deployment](diagrams/en/08-cicd.png)

`.github/workflows/ci.yml` runs on every push to `main` and on every pull request, with two jobs.

**`backend`** starts a PostgreSQL 17 service, installs goose and then:

1. applies the migrations,
2. runs the database rule checks (`constraints.sql`),
3. checks formatting with `gofmt`,
4. runs `go vet ./...`,
5. runs `go test ./...` against the test database.

**`frontend`** uses Node 22 and, from `frontend/`:

1. `npm ci`,
2. `npm run api:types:check`, which fails if the generated API types are out of date with `openapi.yaml`,
3. `npm run typecheck`,
4. `npm run lint`,
5. `npm run format:check`,
6. `npm run build`, which builds both sites,
7. `npm run test`.

`npm run check` runs the same checks except the types check and the build, so run it locally before pushing.

Deployment is described in [deployment.md](deployment.md).
