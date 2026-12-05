# Deployment

EndosoFlow is deployed on [Render](https://render.com) in a project called **EndosoFlow**, inside its
**Production** environment. The project has three services, all built from the same GitHub repository
(`luisalejandrordc/grupo-pana-endoso`):

| Service             | Type             | Root directory | Build                                        | Start / publish              | Notes                                                      |
| ------------------- | ---------------- | -------------- | -------------------------------------------- | ---------------------------- | ---------------------------------------------------------- |
| `endosoflow-api`    | Web service (Go) | `backend/`     | `go build -ldflags="-s -w" -o app ./cmd/api` | `./app`                      | Free plan, region Oregon, health check at `/api/v1/health` |
| `endosoflow-app`    | Static site      | `frontend/`    | `npm ci && npm run build:web`                | publishes `apps/web/dist`    | The staff site                                             |
| `endosoflow-portal` | Static site      | `frontend/`    | `npm ci && npm run build:portal`             | publishes `apps/portal/dist` | The customer portal                                        |

All three redeploy automatically on every commit to the branch connected to the service
(`autoDeployTrigger: commit`).

Outside Render, the deployment also depends on:

- a **PostgreSQL** database, reached through `DATABASE_URL`;
- three **Cloudflare R2** buckets (catalog images, sale documents, employee avatars);
- a **Google Apps Script** web app that sends the email;
- the **Codart** API for DNI and RUC lookups (optional).

## How the pieces connect

```
 Browser ──► endosoflow-app (static)     ──┐  /api/*  rewrite
 Browser ──► endosoflow-portal (static)  ──└────────────────►  endosoflow-api  ──► PostgreSQL
                                                                     │
                                                                     ├──► Cloudflare R2
                                                                     ├──► Google Apps Script
                                                                     └──► Codart
```

Each static site has two rewrite rules, in this order:

| Source   | Destination                                 | Why                                                                          |
| -------- | ------------------------------------------- | ---------------------------------------------------------------------------- |
| `/api/*` | `https://endosoflow-api.onrender.com/api/*` | The site proxies the API, so the browser only ever talks to its own address  |
| `/*`     | `/index.html`                               | Single-page app fallback, so a refresh on `/sales/123` does not return a 404 |

The order matters: rules apply from the top, so the `/api/*` rule must stay **above** the `/*` rule.

The first rule is what makes login work. The API signs people in with a refresh cookie. `onrender.com` is a public
suffix, so `endosoflow-app.onrender.com` and `endosoflow-api.onrender.com` are different sites to a browser, and a
cookie set by the API would be treated as a third-party cookie and blocked. Because requests go through the
rewrite, the cookie belongs to the site the user is on. As a result, a staff session never exists on the
customers' site and vice versa, and **no CORS configuration is needed**.

For this to work the frontend calls the relative path `/api/v1`, which is the default of `VITE_API_BASE_URL`.

> The destination of the rewrite must be the API's **public** URL; Render does not accept the internal address
> for static-site rules. If the API's URL ever changes, update the rule on both static sites.

## Environment variables

Render's exported blueprints list the variables by name only (`sync: false`), so the values live in each
service's **Environment** tab. Never commit them.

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
| `MAIL_DISPATCH_INTERVAL`                                                                                      | How often the email queue is checked, for example `15s`.                                                                                                     |
| `MAIL_LOGO_URL`                                                                                               | Public `https` address of the logo shown in emails. If empty, the API uses `<APP_BASE_URL>/endosoflow-logo-landscape.png`.                                   |
| `CODART_TOKEN`, `CODART_BASE_URL`                                                                             | Codart credentials. Without the token the name lookup is off and the screens use manual entry.                                                               |
| `R2_ACCOUNT_ID`                                                                                               | Cloudflare account ID.                                                                                                                                       |
| `R2_CATALOG_BUCKET`, `R2_CATALOG_ACCESS_KEY_ID`, `R2_CATALOG_SECRET_ACCESS_KEY`, `R2_CATALOG_PUBLIC_BASE_URL` | **Public** bucket for vehicle images, and the public address they are loaded from.                                                                           |
| `R2_DOCUMENTS_BUCKET`, `R2_DOCUMENTS_ACCESS_KEY_ID`, `R2_DOCUMENTS_SECRET_ACCESS_KEY`                         | **Private** bucket for sale documents.                                                                                                                       |
| `R2_AVATARS_BUCKET`, `R2_AVATARS_ACCESS_KEY_ID`, `R2_AVATARS_SECRET_ACCESS_KEY`                               | **Private** bucket for employee profile pictures.                                                                                                            |

Not set in the blueprint, so the defaults apply: `HTTP_ADDR` (the port comes from the `PORT` variable that Render
provides), `COOKIE_SECURE` and `TRUST_PROXY` (both on when `ENV` is `production`), `LOG_LEVEL` (`info`),
`LOG_FORMAT` (`json`) and `SHUTDOWN_TIMEOUT` (`10s`).

### `endosoflow-app` and `endosoflow-portal`

| Variable                | Value                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE_URL`     | `/api/v1` (the default). Keep it relative so the rewrite rule is used.                                |
| `VITE_API_PROXY_TARGET` | Not used in production. It only configures the Vite dev server, so it can be removed from both sites. |

`VITE_` variables are embedded in the built JavaScript and are public. Never put secrets in them.

## First deployment

Do these in order.

1. **Database.** Create a PostgreSQL database and keep its connection URL.
2. **Cloudflare R2.** Create three buckets with different names: catalog (public, with a public URL), documents
   (private) and avatars (private). Create an access key for each one, so a leaked catalog key cannot read the
   private files.
3. **Email.** Deploy `backend/apps-script/Code.gs` as a web app following
   [`backend/apps-script/README.md`](../backend/apps-script/README.md), and keep the `/exec` address and the
   secret.
4. **API.** Create the `endosoflow-api` web service with the settings from the table above and every variable
   from the previous section. You can set `APP_BASE_URL` and `PORTAL_BASE_URL` to the addresses the static sites
   will have before they exist. If the API fails to start, its log lists **every** configuration problem at once.
5. **Migrations.** Render does not run them. From your machine, with goose installed:

   ```bash
   goose -dir backend/db/migrations postgres "$DATABASE_URL" up
   ```

6. **Static sites.** Create `endosoflow-app` and `endosoflow-portal` with the settings from the table, and add the
   two rewrite rules described above to each. If Render gives a site a different address than the one you
   expected, update `APP_BASE_URL` or `PORTAL_BASE_URL` on the API and `MAIL_LOGO_URL` to match.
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

- `https://endosoflow-api.onrender.com/api/v1/health` answers `{"status":"ok","database":"ok"}`. A `503` with
  `"degraded"` means the API runs but cannot reach the database.
- `https://endosoflow-app.onrender.com/api/v1/health` answers the same thing through the rewrite rule. If it does
  not, the rule is missing or points to the wrong address.
- Sign in on the staff site, then **refresh the page**. If you stay signed in, the cookie setup is correct.
- Create an employee and check that the activation email arrives (or appears in the queue).
- Upload a catalog image and a document, and download the document.
- Open the portal's login and sign in with a customer account.

## Updating

Every commit to the connected branch redeploys all three services. The API is built with Go and the sites with
`npm ci`, so a change to `package-lock.json` or `go.sum` is what pins dependency versions in production.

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
|                                                                         |
