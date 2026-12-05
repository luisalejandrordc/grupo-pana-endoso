# EndosoFlow frontend

Two React sites and the packages they share, in one npm workspace:

- **`apps/web`** is the **staff site**: dashboard, sales, customers, vehicle catalog, employees and profile.
- **`apps/portal`** is the **customer portal**: customers follow their own purchases and download their documents.
- **`packages/ui`** is the design system (tokens, CSS, components, hooks, formatters).
- **`packages/api`** is the HTTP client and the TypeScript types generated from the backend's OpenAPI contract.

React 18 · TypeScript · Vite · React Router · TanStack Query · Recharts (dashboard) · Vitest and Testing Library.
The interface is in Spanish; the code and comments are in English.

![Frontend structure](../docs/diagrams/en/02-frontend.png)

## Quick start

You need Node.js 20 or newer and a running backend (see [`backend/README.md`](../backend/README.md)).

```bash
cd frontend
npm install              # once: installs every app and package
npm run dev:web          # staff site       http://localhost:5173
npm run dev:portal       # customer portal  http://localhost:5174   (each in its own terminal)
```

Both dev servers proxy `/api` and `/media` to the API on `http://localhost:8080`, so no CORS setup is needed.
To use another backend, copy the app's `.env.example` to `.env.local` and set `VITE_API_PROXY_TARGET`.

With the demo data loaded (`make seed` from the repository root), sign in with these accounts. The password for all
of them is `Demo-12345!`.

| Site   | Account                                                                                              |
| ------ | ---------------------------------------------------------------------------------------------------- |
| Staff  | document type DNI, number `40123001` (System Admin), `40123002` (manager) or `40123003` (advisor)    |
| Portal | a customer's document type and number, for example RUC `20601000011` (the seed prints the full list) |

## Scripts

Run them from `frontend/`.

| Script                            | What it does                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `npm run check`                   | Typecheck, lint, format check and tests for everything. Run it before committing |
| `npm run build`                   | Builds both sites (`build:web` or `build:portal` for one)                        |
| `npm run test`                    | Tests of every workspace                                                         |
| `npm run typecheck`               | `tsc --noEmit` in every workspace                                                |
| `npm run lint` / `lint:fix`       | ESLint, without or with fixes                                                    |
| `npm run format` / `format:check` | Prettier                                                                         |
| `npm run api:types`               | Regenerates the API types from `../backend/api/openapi.yaml`                     |
| `npm run api:types:check`         | Fails if the generated types are out of date (used by CI)                        |

To run something in one workspace, use `-w`:

```bash
npm run test:watch -w @endosoflow/web
npm test -w @endosoflow/ui
```

The staff app also has integration tests that run against a live backend with seeded data:
`npm run test:integration -w @endosoflow/web`.

## The rules of the workspace

```
 apps/web ────┐
              ├──▶  @endosoflow/ui     (depends on nothing of ours)
 apps/portal ─┘──▶  @endosoflow/api    (depends on nothing of ours)
```

1. **An app may use packages. A package never uses an app. Apps never use each other.** ESLint enforces it with
   `no-restricted-imports`, so a violation fails `npm run lint`.
2. **The two packages are leaves:** neither imports any other `@endosoflow/*` package.
3. **Shared means used by both sites, or about to be.** A component only the staff site needs stays in `apps/web`
   until the portal needs it; then it moves to `@endosoflow/ui`. Do not move code "just in case".
4. **What differs per site stays in the site:** its login and session, routes, screens and shell. The staff site
   signs in against `/auth/employee/login` and the portal against `/auth/customer/login`; both extend the same
   `ApiClient`.
5. **Packages are consumed as source** (their `exports` point at `src/`), so they have no build step and a change
   shows up in both sites immediately. Import only from the package name (`@endosoflow/ui`), never from a deep path.

## Inside an app

Both apps follow the same layout (`apps/web` shown):

```
src/
├── main.tsx             Entry point
├── app/                 Routes, layout (sidebar, topbar), guards, error boundary, navigation
├── features/<name>/     One folder per area: auth, sales, customers, catalog, dashboard, staff, profile
├── shared/              Code used by several features: API client, formats, lookups, phone inputs...
└── styles/
```

A feature folder keeps everything about one area together:

| File                    | Role                                                            |
| ----------------------- | --------------------------------------------------------------- |
| `api.ts`                | Typed calls to the backend, using the generated `Schemas` types |
| `queries.ts`            | TanStack Query hooks and query-key factories built on `api.ts`  |
| `*Page.tsx` and friends | The screens and their components                                |
| `*.test.ts(x)`          | Tests, next to the code they cover                              |

Pages are loaded lazily from `app/routes.tsx`. Routes restricted by role (for example `/staff`, System Admin only)
use the `RequireRole` guard, and `app/navigation.ts` hides what the current role cannot open. The backend still
enforces every permission.

### Adding a feature

1. Create `src/features/<name>/` with `api.ts` and `queries.ts`, following an existing feature such as `customers`.
2. Build the page component and its tests.
3. Register the route (lazy-loaded, with `RequireRole` if it is restricted) in `app/routes.tsx` and the menu entry
   in `app/navigation.ts`.
4. If it needs an endpoint that does not exist, change the backend and `openapi.yaml` first, then run
   `npm run api:types`.

### Adding a shared component

Put it in `packages/ui/src/components/`, export it from `packages/ui/src/index.ts`, add its test next to it and its
CSS in `packages/ui/src/styles/components/`.

## Talking to the API

Every call goes through the relative path `/api/v1` (`VITE_API_BASE_URL` defaults to it). The API signs people in
with a refresh cookie, and browsers only send it freely when the site and the API are the same site. So in
production each site proxies `/api/*` to the API with a rewrite rule instead of calling it directly. Keep the base
URL relative unless you know why you are changing it.

`@endosoflow/api` attaches the access token and refreshes it when the API answers 401. The `Schemas` types it
exports come from `backend/api/openapi.yaml`, and CI fails if they drift (`npm run api:types:check`).

![Authentication and request flow](../docs/diagrams/en/06-auth-flow.png)

## Building and deploying

Both sites deploy to Render as separate static sites. Each build is `npm ci && npm run build:web` (or
`build:portal`), run from this folder, and the output is `apps/web/dist` or `apps/portal/dist`. The rewrite rules,
the headers and the one decision that affects login are in [docs/deployment.md](../docs/deployment.md), and the
setup is described as code in [`render.yaml`](../render.yaml).

## Conventions

- Format with Prettier (`npm run format`); CI runs `format:check`.
- Type imports use inline `type` modifiers (enforced by ESLint).
- Unused variables and arguments must start with `_`.
- Display money, dates and times with the formatters of `@endosoflow/ui` (`formatMoney`, `formatDate`,
  `formatDateTime`) so every screen shows them the same way.
- Keep tests next to the code. Component tests use Testing Library.

## More documentation

| Document                                          | Contents                                            |
| ------------------------------------------------- | --------------------------------------------------- |
| [docs/architecture.md](../docs/architecture.md)   | How the frontend, backend and database fit together |
| [docs/api.md](../docs/api.md)                     | Authentication and endpoint overview                |
| [docs/sales-process.md](../docs/sales-process.md) | The 13 tasks, roles and permissions                 |
| [docs/development.md](../docs/development.md)     | Commands, tests and CI                              |
| [docs/deployment.md](../docs/deployment.md)       | Deployment on Render                                |
