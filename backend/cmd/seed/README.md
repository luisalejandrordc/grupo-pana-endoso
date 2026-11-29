# Seed

Fills a development or staging database with a believable history: employees, customers, a catalog with
pictures, a few dozen sales at every stage, and months of sign-in activity. Its main purpose is to make the BI
dashboard worth looking at.

```bash
make seed                              # 72 sales over the last 210 days
make seed ARGS="-list-images"          # where each vehicle picture goes, and which ones exist
make seed ARGS="-sales 120 -days 300"  # a bigger history
```

It reads `backend/.env`. It refuses to run in production, asks for `-yes` in staging, and refuses a second run on
the same database (reset it first, for example `make db-reset`).

## How it works

The seed does not insert rows behind the application's back. It calls the same services as the API (staff,
customers, catalog, sales, tasks, documents, auth), so validation, the audit trail, snapshots and files are the
real ones.

**A simulated clock.** Every service is given a clock that the seed moves through the story of each sale. Sales
start between `-days` ago and today. Each one is simulated forward, task by task, at working hours in Lima time
(Mon–Fri 08:00–19:00, Sat 08:00–13:00). Whatever has not finished by today stays in progress, so late,
approaching and stalled tasks come out of the SLA arithmetic and are not faked.

**What the history contains** (the mix is fixed by quotas, so every `-seed` gives a similar dashboard):

- sales completed, in progress at every task, cancelled in every category (some reopened later), reassigned,
  forgotten for days, and "slow" accounts that run late;
- tasks restarted, reopened, and corrected after completion; payment and invoice mismatches with their reasons;
- an advisor who left the company (his sales were handed over first), advisors who are faster or slower, and one
  who joined later;
- employees and customers activated through the real activation flow, so they can sign in;
- two customers whose welcome email was never opened (their portal account stays pending);
- sign-ins through the real login flow: typos, five-failure lockouts, password resets, strangers trying
  document numbers, and the former employee trying to come back. These fill `access_logs`;
- notifications in the outbox with the outcome the dispatcher would have left (sent, a few failed or skipped).
  None stays pending unless you pass `-pending N`, because a running API would try to send them.

## Accounts

Every account uses the password `Demo-12345!` (change it with `-password`). Employees sign in with their DNI,
for example `40123001` and `40123009` (the two system admins), `40123002` (manager), `40123003`…`40123007`
(advisors; `40123008` is the advisor who left, so his account is inactive). Customers sign in to the
portal with their document type and number, for example `RUC 20601000011` (Embajada del Japón). The run prints
the full list at the end.

The first admin is created like `make bootstrap-admin` does and the second one by the first, through the normal
staff flow. If the database already has a System Admin, the seed uses that account as the first admin (it does
not create `40123001`, and its password stays yours) and still creates `40123009`.

## Files and R2

Files go where the API keeps them: catalog pictures to the public bucket, sale documents to the private one,
employee photos to the avatars one. With the `R2_*` variables set (even when `ENV=local`) they go to Cloudflare
R2; without them, to `LOCAL_MEDIA_DIR`. A full run uploads about 1,000 small files, so against R2 expect a few
minutes. A database reset does not delete what is already in the buckets: objects from earlier runs stay
there until you remove them in Cloudflare.

## Vehicle pictures

Put real photos in `assets/vehicles/<model>/<color>/<viewpoint>.jpg` (also `.png` or `.webp`). See
[assets/vehicles/README.md](assets/vehicles/README.md). Colors without a `main_view` get a drawn placeholder, or
the run fails if you pass `-require-photos`. Employee photos are optional: `assets/avatars/<document number>.jpg`.

## Flags

| Flag              | Default                      |                                                         |
| ----------------- | ---------------------------- | ------------------------------------------------------- |
| `-sales`          | 72                           | sales to create                                         |
| `-days`           | 210                          | days of history (the dashboard keeps up to three years) |
| `-seed`           | 7                            | random seed; the same value tells the same story        |
| `-password`       | `Demo-12345!`                | password of every account                               |
| `-vehicles`       | `./cmd/seed/assets/vehicles` | pictures folder (`SEED_VEHICLES_DIR`)                   |
| `-avatars`        | `./cmd/seed/assets/avatars`  | employee photos folder (`SEED_AVATARS_DIR`)             |
| `-require-photos` | off                          | fail if a color has no real `main_view`                 |
| `-list-images`    | off                          | show where pictures go and exit                         |
| `-pending`        | 0                            | leave the newest N notifications pending                |
| `-yes`            | off                          | confirm seeding a staging environment                   |

## Changing the data

- Catalog: edit `assets/vehicles/catalog.json` (models, versions, prices, colors).
- Team and customers: `cast.go`. Scenario mix (shares of cancelled, reopened, slow sales...): `makePlans` in
  `sales.go`. Task durations: `duration` and `waitHours` in `sales.go`.
- Tests that need no database: `go test ./cmd/seed`.
