# Configuration

The API is configured only through environment variables, read once at startup by
`backend/internal/platform/config`. If anything is wrong, the API refuses to start and prints **every** problem
at once, so you can fix them in one go.

For local development, copy the template and edit it. The Makefile loads this file automatically:

```bash
cp backend/.env.example backend/.env
```

`.env` files are ignored by git. Never commit real secrets; only `.env.example` files belong in the repository.

## Backend

### Application and server

| Variable           |    Required     | Default                             | Description                                                                                                 |
| ------------------ | :-------------: | ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ENV`              |                 | `local`                             | `local`, `test`, `staging` or `production`. It changes several defaults and safety checks, described below. |
| `HTTP_ADDR`        |                 | `:8080`                             | Address the server listens on. If empty, `PORT` is used (`:$PORT`), which hosts such as Render provide.     |
| `SHUTDOWN_TIMEOUT` |                 | `10s`                               | How long to wait for in-flight requests when shutting down.                                                 |
| `APP_BASE_URL`     | outside `local` | `http://localhost:5173` in `local`  | Public address of the staff site, with no path. Used in emailed links.                                      |
| `PORTAL_BASE_URL`  | outside `local` | `http://localhost:5174` in `local`  | Public address of the customer portal, with no path. Used in emailed links.                                 |
| `LOG_LEVEL`        |                 | `info`                              | `debug`, `info`, `warn` or `error`.                                                                         |
| `LOG_FORMAT`       |                 | `text` in `local`, otherwise `json` | `text` is readable; `json` suits hosting platforms.                                                         |

In `staging` and `production`, `APP_BASE_URL` and `PORTAL_BASE_URL` must be `https` addresses.

### Database

| Variable            | Required  | Description                                                                                                                                 |
| ------------------- | :-------: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      |    yes    | PostgreSQL connection URL used by the API, the seed and the admin bootstrap, and by `make migrate-up`.                                      |
| `TEST_DATABASE_URL` | for tests | Connection URL of a separate database used by the Go tests and `make db-verify`. Tests that need a database are skipped when it is not set. |

The `Makefile` derives the database names from these URLs for `db-create`, `db-drop` and `db-reset`, so keep
different database names in the two variables. **`make db-verify` drops and recreates the test database.**

### Authentication

| Variable        | Required | Default                                             | Description                                                                               |
| --------------- | :------: | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `JWT_SECRET`    |   yes    |                                                     | Signs access tokens. At least 32 characters. Generate one with `openssl rand -base64 48`. |
| `COOKIE_SECURE` |          | `true` in staging and production, otherwise `false` | The `Secure` flag of the refresh cookie.                                                  |
| `TRUST_PROXY`   |          | `true` in staging and production, otherwise `false` | Read the client IP from `X-Forwarded-For` (needed behind a proxy, for lockout and logs).  |

### Email

| Variable                       | Default                                        | Description                                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MAIL_APPS_SCRIPT_URL`         | empty                                          | URL of the deployed Google Apps Script web app (`https`). Leave empty in local and test to write emails to the log instead of sending them.                                   |
| `MAIL_APPS_SCRIPT_HMAC_SECRET` | empty                                          | Shared secret that signs each request. At least 32 characters, and the same value as the script's `MAIL_APPS_SCRIPT_HMAC_SECRET` property. Must be set together with the URL. |
| `MAIL_ALLOWED_RECIPIENTS`      | empty                                          | Comma-separated addresses or `@domains`. When set, nothing is sent to anyone outside the list. **Required in `staging`** when email is configured.                            |
| `MAIL_DISPATCH_INTERVAL`       | `15s`                                          | How often the queue is checked (minimum `5s`). New notifications wake the dispatcher immediately.                                                                             |
| `MAIL_LOGO_URL`                | `<APP_BASE_URL>/endosoflow-logo-landscape.png` | Public `https` address of the logo shown in the email header. Mail clients cannot load images from `localhost`.                                                               |

How to deploy the script is explained in [`backend/apps-script/README.md`](../backend/apps-script/README.md).

### Codart (DNI and RUC lookup)

| Variable          | Description                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `CODART_TOKEN`    | API token. Without it the API still runs and the name lookup answers "unavailable", so the screens fall back to manual entry. |
| `CODART_BASE_URL` | Codart API address (the template uses `https://api-codart.cgrt.org`).                                                         |

### Object storage (Cloudflare R2)

R2 is used when `R2_ACCOUNT_ID` is set. Each of the three buckets has its own name and access key, so a leaked
catalog key cannot read private files.

| Variable                                                                                                      | Description                                                                               |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `R2_ACCOUNT_ID`                                                                                               | Cloudflare account ID. Setting it turns R2 on.                                            |
| `R2_CATALOG_BUCKET`, `R2_CATALOG_ACCESS_KEY_ID`, `R2_CATALOG_SECRET_ACCESS_KEY`, `R2_CATALOG_PUBLIC_BASE_URL` | **Public** bucket for vehicle images, and the public address the browser loads them from. |
| `R2_DOCUMENTS_BUCKET`, `R2_DOCUMENTS_ACCESS_KEY_ID`, `R2_DOCUMENTS_SECRET_ACCESS_KEY`                         | **Private** bucket for sale documents.                                                    |
| `R2_AVATARS_BUCKET`, `R2_AVATARS_ACCESS_KEY_ID`, `R2_AVATARS_SECRET_ACCESS_KEY`                               | **Private** bucket for employee profile pictures.                                         |
| `R2_ENDPOINT`                                                                                                 | Optional endpoint override, meant for tests.                                              |

Validation rules: within each group, either every variable is set or none is, and the three buckets must have
different names.

Without R2:

- In `local` and `test`, files are kept in a folder served at `/media`, which is public and for development only.
  `LOCAL_MEDIA_DIR` (default `./var/media`) and `MEDIA_BASE_URL` (default `http://localhost:8080/media`) control it.
- In any other environment, uploads and downloads fail with an explicit error.

### Demo seed

Used only by `make seed`, never by the API. The seed reads the same `backend/.env` (it needs the database and,
if you want the files in R2, the `R2_*` variables) plus these optional variables, which are the defaults of its
command-line flags:

| Variable            | Default                              | Flag          | Description                                                       |
| ------------------- | ------------------------------------ | ------------- | ----------------------------------------------------------------- |
| `SEED_VEHICLES_DIR` | `./cmd/seed/assets/vehicles`         | `-vehicles`   | Folder with vehicle photos, as `<model>/<color>/<viewpoint>.jpg`. |
| `SEED_AVATARS_DIR`  | `./cmd/seed/assets/avatars`          | `-avatars`    | Optional employee photos named after the document number.         |
| `SEED_STAFF_FILE`   | `./cmd/seed/assets/staff.local.json` | `-staff-file` | Optional JSON file with real people to create as System Admins.   |

The password of the demo accounts and the other options are flags, not variables: `-password` (default
`Demo-12345!`), `-seed`, `-require-photos` and so on. See [development.md](development.md#demo-data-seed).

## Frontend

Each app reads its own `.env` file (a template is in `frontend/apps/web/.env.example` and
`frontend/apps/portal/.env.example`).

| Variable                | Default                 | Description                                                                                                                                                                                                                  |
| ----------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE_URL`     | `/api/v1`               | Where the API lives. The relative default works when a dev proxy or a hosting rewrite rule makes it same-origin, which keeps the refresh cookie first-party. A full URL such as `https://api.example.com/api/v1` also works. |
| `VITE_API_PROXY_TARGET` | `http://localhost:8080` | Used only by the Vite dev server: where to proxy `/api` and `/media`.                                                                                                                                                        |

Variables beginning with `VITE_` are embedded in the built JavaScript and are visible to anyone, so never put
secrets in them.

## Behavior by environment

|                                        | `local`                   | `test`                    | `staging`                        | `production`                    |
| -------------------------------------- | ------------------------- | ------------------------- | -------------------------------- | ------------------------------- |
| Without R2                             | Files on local disk       | Files on local disk       | Uploads fail                     | Uploads fail                    |
| Without mail URL                       | Emails written to the log | Emails written to the log | Notifications wait in the queue  | Notifications wait in the queue |
| `COOKIE_SECURE`, `TRUST_PROXY` default | off                       | off                       | on                               | on                              |
| `https` required for base URLs         | no                        | yes                       | yes                              | yes                             |
| `MAIL_ALLOWED_RECIPIENTS`              | optional                  | optional                  | required when mail is configured | optional                        |
| Seed                                   | allowed                   | allowed                   | needs `-yes`                     | refused                         |
