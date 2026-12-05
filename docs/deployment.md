# Deployment

EndosoFlow is deployed on [Render](https://render.com) in a project called **EndosoFlow**, inside its
**Production** environment. The project has three services, all built from the same GitHub repository
(`luisalejandrordc/grupo-pana-endoso`). The whole setup is described as code in
[`render.yaml`](../render.yaml) at the repository root (see [Blueprint](#blueprint)).

| Service             | Type             | Root directory | Build                                        | Start / publish              | Notes                    |
| ------------------- | ---------------- | -------------- | -------------------------------------------- | ---------------------------- | ------------------------ |
| `endosoflow-api`    | Web service (Go) | `backend/`     | `go build -ldflags="-s -w" -o app ./cmd/api` | `./app`                      | Free plan, region Oregon |
| `endosoflow-app`    | Static site      | `frontend/`    | `npm ci && npm run build:web`                | publishes `apps/web/dist`    | The staff site           |
| `endosoflow-portal` | Static site      | `frontend/`    | `npm ci && npm run build:portal`             | publishes `apps/portal/dist` | The customer portal      |

Outside Render, the deployment also depends on:

- a **PostgreSQL** database, reached through `DATABASE_URL`;
- three **Cloudflare R2** buckets (catalog images, sale documents, employee avatars);
- a **Google Apps Script** web app that sends the email;
- the **Codart** API for DNI and RUC lookups (optional).

## How the pieces connect

![System architecture](diagrams/en/01-architecture.png)

Each static site has two rewrite rules, in this order:

| Source   | Destination                                 | Why                                                                          |
| -------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `/api/*` | `https://endosoflow-api.onrender.com/api/*` | The site proxies the API, so the browser only ever talks to its own address  |
| `/*`     | `/index.html`                               | Single-page app fallback, so a refresh on `/sales/123` does not return a 404 |

The order matters: rules apply from the top, so the `/api/*` rule must stay **above** the `/*` rule. The
destination of the first rule must be the API's **public** URL; Render does not accept the internal address for
static-site rules.

### Why the rewrite is needed

The API signs people in with a **refresh cookie**. Browsers only send that cookie freely when the site and the API
are the _same site_. `onrender.com` is on the Public Suffix List, so `endosoflow-app.onrender.com`,
`endosoflow-portal.onrender.com` and `endosoflow-api.onrender.com` are **three different sites** to a browser. A
cookie set by the API would be a third-party cookie, which modern browsers block, and login would seem to work
until the page is refreshed.

Because requests go through the rewrite, the cookie belongs to the site the user is on. Two consequences:

- a staff session never exists on the customers' site and vice versa, and **no CORS configuration is needed**;
- the frontend must call the relative path `/api/v1`, which is the default of `VITE_API_BASE_URL`.

The refresh cookie is `HttpOnly`, `Secure` (when `COOKIE_SECURE` is on, the default in production),
`SameSite=Strict`, has no `Domain` attribute (it is bound to the host) and is limited to the path `/api/v1/auth`.

### Using your own domain

A custom domain is recommended in the long term. Customers will type or bookmark the address and see it in emails,
and a Render subdomain says nothing about Grupo Pana. Render supports custom domains on static sites, so the
simplest path is to put one on **each static site** (for example `app.<yourdomain>` and `portal.<yourdomain>`) and
**keep the rewrite rules**. Then update `APP_BASE_URL` and `PORTAL_BASE_URL` on the API.

Putting the API on its own address too (for example `api.<yourdomain>`) and calling it directly from the browser
is **not supported today**: the API has no CORS handling, so cross-origin requests would be blocked. It would
need CORS middleware with the two explicit origins and credentials allowed, plus `VITE_API_BASE_URL` pointing to
the API.

### Names and search engines

The service names are not secrets and protect nothing; login does. `endosoflow-portal` matches the code and the
data model, and `endosoflow-app` is the staff site (the code calls it `apps/web`; Render's service name is
independent of the folder name). `onrender.com` subdomains are shared by every Render customer, so a name that is
already taken gets a random suffix. Read the URL Render gives you and use that one in the settings below.

Both sites ship `noindex` (a `<meta>` tag, `robots.txt` and an `X-Robots-Tag` header) so search engines do not
list them.

## Blueprint

[`render.yaml`](../render.yaml) describes the three services: build and start commands, root directories, the
health check, the rewrite rules and the security headers of the static sites, and the names of every environment
variable. Secrets are declared with `sync: false`, so their values are never stored in the repository; Render asks
for them when the Blueprint is applied.

Things to know:

- It uses the same format Render exports (`projects` and `environments`), so it targets the **EndosoFlow** project
  and its **Production** environment.
- It must live at the repository root, which is where Render looks for it by default.
- The rewrite destination cannot reference another service, so the API address is written out. Change it if the
  API's URL changes.
- Before applying it to services that already exist, check in the Render dashboard how Render matches them (it
  shows a preview of what will be created or changed). If in doubt, try it first in a new project.
- When you change a service's settings in the dashboard, change `render.yaml` too, so the file keeps describing
  what is deployed.

## Settings of each service

### Static sites (`endosoflow-app`, `endosoflow-portal`)

| Field             | `endosoflow-app`                     | `endosoflow-portal`              |
| ----------------- | ------------------------------------ | -------------------------------- |
| Root directory    | `frontend`                           | `frontend`                       |
| Build command     | `npm ci && npm run build:web`        | `npm ci && npm run build:portal` |
| Publish directory | `apps/web/dist`                      | `apps/portal/dist`               |
| `NODE_VERSION`    | `22` (the project needs 20 or newer) | `22`                             |

Both apps need the repository's `frontend/` folder, because the shared packages (`packages/ui` and `packages/api`)
live inside it. That is why the root directory is `frontend` and not `frontend/apps/web`.

Headers set on both sites: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex,
nofollow`, and a long-lived `Cache-Control` for `/assets/*` (the files Vite names with a content hash). The
`Referrer-Policy` is `no-referrer` on the staff site, because its emailed links carry a one-use token in the
address, and `strict-origin-when-cross-origin` on the portal.

Environment variables of a static site exist only while building. Neither site needs one: `VITE_API_BASE_URL`
defaults to `/api/v1`. `VITE_API_PROXY_TARGET` only configures the Vite dev server and is not used in production.
`VITE_` variables are embedded in the built JavaScript and are public, so never put secrets in them.

### `endosoflow-api`

The meaning of each variable is in [configuration.md](configuration.md). These are the values that fit this
deployment:

| Variable                                                                                                      | Value                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ENV`                                                                                                         | `production`. This turns on secure cookies and proxy trust, requires `https` base URLs, and stops the API from falling back to local disk or log-only email. |
| `DATABASE_URL`                                                                                                | Connection URL of the PostgreSQL database.                                                                                                                   |
| `JWT_SECRET`                                                                                                  | A random secret of at least 32 characters (`openssl rand -base64 48`). Rotating it invalidates the access tokens in circulation.                             |
| `APP_BASE_URL`                                                                                                | Public address of `endosoflow-app`, with no path, for example `https://endosoflow-app.onrender.com`. Used in emailed links.                                  |
| `PORTAL_BASE_URL`                                                                                             | Public address of `endosoflow-portal`, with no path. Used in emailed links.                                                                                  |
| `MAIL_APPS_SCRIPT_URL`, `MAIL_APPS_SCRIPT_HMAC_SECRET`                                                        | The `/exec` address of the deployed script and the shared secret (at least 32 characters). Set both.                                                         |
| `MAIL_ALLOWED_RECIPIENTS`                                                                                     | Optional. If it is not empty, nothing is sent to anyone outside the list, so leave it empty when real customers should receive email.                        |
| `CODART_TOKEN`, `CODART_BASE_URL`                                                                             | Codart credentials. Without the token the name lookup is off and the screens use manual entry.                                                               |
| `R2_ACCOUNT_ID`                                                                                               | Cloudflare account ID.                                                                                                                                       |
| `R2_CATALOG_BUCKET`, `R2_CATALOG_ACCESS_KEY_ID`, `R2_CATALOG_SECRET_ACCESS_KEY`, `R2_CATALOG_PUBLIC_BASE_URL` | **Public** bucket for vehicle images, and the public address they are loaded from.                                                                           |
| `R2_DOCUMENTS_BUCKET`, `R2_DOCUMENTS_ACCESS_KEY_ID`, `R2_DOCUMENTS_SECRET_ACCESS_KEY`                         | **Private** bucket for sale documents.                                                                                                                       |
| `R2_AVATARS_BUCKET`, `R2_AVATARS_ACCESS_KEY_ID`, `R2_AVATARS_SECRET_ACCESS_KEY`                               | **Private** bucket for employee profile pictures.                                                                                                            |

Not set in the blueprint, so the defaults apply: `HTTP_ADDR` (the port comes from the `PORT` variable that Render
provides), `COOKIE_SECURE` and `TRUST_PROXY` (both on when `ENV` is `production`), `LOG_LEVEL` (`info`),
`LOG_FORMAT` (`json`), `SHUTDOWN_TIMEOUT` (`10s`), `MAIL_LOGO_URL` (`<APP_BASE_URL>/endosoflow-logo-landscape.png`),
and `MAIL_DISPATCH_INTERVAL` (`15s`).

**The links in emails.** The backend builds the activation and password-reset links (`/activate-account?token=…`
and `/reset-password?token=…`) from `APP_BASE_URL` and `PORTAL_BASE_URL`. They must be the sites' real hostnames:
if any site is deployed under one address and the backend says another, every email link opens a site that does
not exist. Update it whenever the site's address changes, including when you move to a custom domain. These links are routes of the
app, not files, so they only open because of the `/*` rewrite rule.

## First deployment

Do these in order.

1. **Database.** Create a PostgreSQL database and keep its connection URL.
2. **Cloudflare R2.** Create three buckets with different names: catalog (public, with a public URL), documents
   (private) and avatars (private). Create an access key for each one, so a leaked catalog key cannot read the
   private files.
3. **Email.** Deploy `backend/apps-script/Code.gs` as a web app following
   [`backend/apps-script/README.md`](../backend/apps-script/README.md), and keep the `/exec` address and the
   secret.
4. **Services.** Apply [`render.yaml`](../render.yaml) as a Blueprint, or create the three services by hand with the
   settings above. Fill in every variable of the API. You can set `APP_BASE_URL` and `PORTAL_BASE_URL` to the
   addresses the static sites will have before they exist. If the API fails to start, its log lists **every**
   configuration problem at once.
5. **Migrations.** Render does not run them. From your machine, with goose installed:

   ```bash
   goose -dir backend/db/migrations postgres "$DATABASE_URL" up
   ```

6. **Addresses.** If Render gave a site a different address than the one you expected, update `APP_BASE_URL` or
   `PORTAL_BASE_URL` and `MAIL_LOGO_URL` on the API, and the rewrite destination if the API's address differs.
7. **First System Admin.** The seed refuses to run in production, so create the first admin with
   `bootstrap-admin`. Run it from your machine against the production database, setting the variables that the
   configuration check needs:

   ```bash
   cd backend
   ENV=production \
   DATABASE_URL="<production database url>" \
   JWT_SECRET="<the same secret as the API>" \
   APP_BASE_URL="https://endosoflow-app.onrender.com" \
   PORTAL_BASE_URL="https://endosoflow-portal.onrender.com" \
   go run ./cmd/bootstrap-admin \
     -doc-number 10000001 -first-name Ada -last-name Admin -gender F \
     -phone 999111222 -email ada@example.com -birthdate 1990-01-01 -hire-date 2026-01-01
   ```

   It prints an activation link valid for 72 hours. Open it to set the password. It refuses to run if an active
   System Admin already exists.

8. **Check** that everything works (next section).

## Checking a deployment

1. `https://endosoflow-api.onrender.com/api/v1/health` answers `{"status":"ok","database":"ok"}`. A `503` with
   `"degraded"` means the API runs but cannot reach the database.
2. `https://endosoflow-app.onrender.com/api/v1/health` answers the same thing through the rewrite rule. If it does
   not, the rule is missing or points to the wrong address.
3. Open a deep link directly (for example `/sales` on the staff site, or any address of the portal) and refresh: it
   must not return a 404.
4. Sign in on the staff site, then **refresh the page**. If you stay signed in, the cookie setup is correct. If you
   are sent back to the login, the refresh cookie is being blocked: re-read [Why the rewrite is
   needed](#why-the-rewrite-is-needed).
5. `/robots.txt` on each site answers `Disallow: /`.
6. Create an employee and check that the activation email arrives, and that its link opens the app.
7. Upload a catalog image and a document, and download the document.
8. Open the portal and sign in with a customer account.

## Updating

Render redeploys a service when a commit changes files under its **root directory**, so:

| Commit changes                                   | Redeploys                                  |
| ------------------------------------------------ | ------------------------------------------ |
| `backend/`                                       | the API                                    |
| `frontend/`                                      | both static sites (they share `packages/`) |
| anything else (`docs/`, `README.md`, `.github/`) | nothing                                    |

The API is built with Go and the sites with `npm ci`, so a change to `go.sum` or `package-lock.json` is what pins
dependency versions in production.

**Database changes need care because migrations are not run on deploy.** Apply new migrations yourself, and do
it **before** the new code starts, so the code never runs against an old schema:

```bash
export DATABASE_URL="<production database url>"
goose -dir backend/db/migrations postgres "$DATABASE_URL" status   # what is pending
goose -dir backend/db/migrations postgres "$DATABASE_URL" up
```

Call goose directly rather than through `make`: the Makefile reads `DATABASE_URL` from `backend/.env`, which
normally points at your local database.

Migrations only have an `Up` section, so a rollback of the code does not undo the schema. Write migrations so the
previous version of the code keeps working with them (add columns and tables rather than renaming or dropping
them in the same release).

To roll back the code, redeploy a previous deploy from the Render dashboard.

![CI/CD and deployment](diagrams/en/08-cicd.png)

## Limits of the free plan

`endosoflow-api` runs on Render's free plan. Free web services are put to sleep after a period without traffic,
so the first request after a quiet period is slow while the service starts again. This also matters for the
background work, because the email dispatcher and the retry of failed file deletions run **inside the API
process**:

- while the service sleeps, queued emails wait in the database and go out when it wakes up;
- reminders and notifications can therefore arrive late.

If these delays are a problem, move the API to a paid plan so it stays running.

## Troubleshooting

| Symptom                                                                 | Likely cause                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The API does not start                                                  | Read its log: it lists every invalid or missing variable (`JWT_SECRET` shorter than 32 characters, an `http` base URL, `MAIL_APPS_SCRIPT_URL` without its secret, R2 variables set only in part, two buckets with the same name).                      |
| Login seems to work but you are signed out after a refresh              | The browser is blocking the cookie, so requests are not going through the `/api/*` rewrite, for example `VITE_API_BASE_URL` points at the API's own address.                                                                                           |
| A page returns 404 when refreshed                                       | The `/*` to `/index.html` rewrite is missing, or it sits above the `/api/*` rule.                                                                                                                                                                      |
| Requests to `/api/...` from a site return the HTML page instead of JSON | The `/api/*` rewrite is missing, or it sits below the `/*` rule.                                                                                                                                                                                       |
| `ROUTE_NOT_FOUND` on `/api/...` from a site                             | The `/api/*` rewrite exists but its destination does not end in `/api/*`.                                                                                                                                                                              |
| Uploads fail with `STORAGE_UNAVAILABLE`                                 | R2 is not configured or a key or bucket name is wrong. With `ENV=production` there is no local-disk fallback.                                                                                                                                          |
| Vehicle images do not show                                              | `R2_CATALOG_PUBLIC_BASE_URL` is wrong, or the catalog bucket is not public.                                                                                                                                                                            |
| No emails arrive                                                        | `MAIL_APPS_SCRIPT_URL` or the secret is missing or wrong (the secrets must match the script's property), `MAIL_ALLOWED_RECIPIENTS` excludes the recipient, or the Gmail account's daily quota is used up (about 100 messages a day on a free account). |
| Email links open a page that does not exist                             | `APP_BASE_URL` or `PORTAL_BASE_URL` does not match the real address of the site.                                                                                                                                                                       |
| Emails show a broken logo                                               | `MAIL_LOGO_URL` points to a file that does not exist.                                                                                                                                                                                                  |
| The name lookup always asks for manual entry                            | `CODART_TOKEN` is not set, or the Codart quota for the month is exhausted.                                                                                                                                                                             |
