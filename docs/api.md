# API overview

The API is JSON over HTTP under `/api/v1`. The complete contract (every endpoint, request body, response and
error) is [`backend/api/openapi.yaml`](../backend/api/openapi.yaml). It is the source of truth: a Go test fails
whenever the router and the file disagree. This page is a map of it, not a replacement.

To browse the contract visually, open the YAML file in any OpenAPI viewer such as Swagger Editor or Redoc.

## Conventions

- Fields are `camelCase` and identifiers are UUIDs.
- Timestamps are ISO 8601 in UTC; calendar dates are `YYYY-MM-DD`.
- Money is a string with two decimals (`"1250.50"`), in USD.
- Lists are paginated with `page` and `pageSize` (default 20, maximum 100). Many lists also take `q` (search) and
  filters, for example `GET /sales?state=active&milestone=4&advisorId=...`.
- Editable resources carry a `version`. An update must send the version it read, and a stale one is rejected
  with `VERSION_CONFLICT`.
- Uploads use `multipart/form-data` (documents and catalog images).

### Errors

Every failure has the same shape:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Texto en español seguro para mostrar.",
    "fields": [{ "field": "email", "code": "INVALID", "message": "..." }],
    "requestId": "..."
  }
}
```

`code` is a stable English value to program against, `message` is Spanish text that is safe to show to the user,
and `requestId` matches the entry in the server log. The list of codes is in the description of the OpenAPI file.
Common ones are `VALIDATION_FAILED`, `VERSION_CONFLICT`, `INVALID_CREDENTIALS`, `FORBIDDEN`, `RATE_LIMITED`,
`ROUTE_NOT_FOUND` and `METHOD_NOT_ALLOWED`.

## Authentication

There are two separate kinds of account, with separate endpoints, tokens and cookies.

|                | Employees (staff site)                                     | Customers (portal)                                           |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------------ |
| Sign in        | `POST /auth/employee/login`                                | `POST /auth/customer/login`                                  |
| Body           | `documentType`, `documentNumber`, `password`, `rememberMe` | same fields (`documentType` can be DNI, CE, PAS, CDI or RUC) |
| Refresh        | `POST /auth/refresh`                                       | `POST /auth/customer/refresh`                                |
| Sign out       | `POST /auth/logout`                                        | `POST /auth/customer/logout`                                 |
| Refresh cookie | `ef_employee_refresh`                                      | `ef_customer_refresh`                                        |

The flow is the same for both:

1. **Sign in.** The response contains a short-lived access token (15 minutes) and sets the refresh token as an
   `HttpOnly` cookie scoped to `/api/v1/auth`.
2. **Call the API** with `Authorization: Bearer <access token>`.
3. **When the access token expires** (`401`), call the refresh endpoint. It rotates the refresh cookie and returns
   a new access token. Calls that rely on the cookie (refresh and logout) must also send the header
   `X-Requested-With: EndosoFlow`, otherwise they are rejected with `CSRF_REJECTED`.

![Authentication and request flow](diagrams/en/06-auth-flow.png)

A customer's access token is refused by every staff endpoint, and an employee's token is refused by the portal.

Every sign-in failure (unknown account, wrong password, locked, inactive, not yet activated) answers the same
`INVALID_CREDENTIALS`, so the API does not reveal which accounts exist. After five failures within 15 minutes the
account is locked for 15 minutes.

New accounts are activated through an emailed link (`POST /auth/activate`), and passwords are recovered with
`POST /auth/forgot-password` and `POST /auth/reset-password` (customers use `POST /auth/customer/forgot-password`).

`GET /health` needs no authentication and reports the liveness of the API and the database.

## Endpoints by area

Role notes in parentheses show who may call an endpoint when it is restricted. "Advisor" access is limited to
their own sales and customers.

### Account (employees)

| Method and path                     | Purpose                           |
| ----------------------------------- | --------------------------------- |
| `GET /me`                           | The signed-in employee            |
| `PUT /me/password`                  | Change own password               |
| `PUT /me/photo`, `DELETE /me/photo` | Set or remove own profile picture |

### Staff (`/employees`)

| Method and path                                                        | Purpose                                                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET`, `POST /employees`                                               | List or create employees; creating sends the activation link (Admin)                  |
| `GET`, `PATCH`, `DELETE /employees/{id}`                               | Read, edit (including role) or permanently delete an employee without history (Admin) |
| `POST /employees/{id}/deactivate`, `/reactivate`, `/resend-activation` | Account lifecycle (Admin)                                                             |
| `GET /employees/{id}/photo`                                            | Short-lived address of a profile picture (any staff)                                  |
| `GET /advisors`                                                        | Active advisors for pickers (Admin, Manager)                                          |

### Customers

| Method and path                                                        | Purpose                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------ |
| `GET`, `POST /customers`                                               | List customers in scope or create one                  |
| `GET /customers/lookup`                                                | Check whether a customer already exists for a document |
| `GET`, `PATCH`, `DELETE /customers/{id}`                               | Read, edit or delete a customer without sales (Admin)  |
| `POST /customers/{id}/deactivate`, `/reactivate`, `/resend-activation` | Account lifecycle (Admin, Manager)                     |
| `GET /lookups/identity`                                                | Fill in a name from a DNI or RUC through Codart        |
| `GET /lookups/identity/quota`                                          | Codart usage this month (Admin)                        |

### Catalog

| Method and path                                                       | Purpose                                                                |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `GET`, `POST /vehicle-models`                                         | List models or create one with its first version, color and main image |
| `GET`, `PATCH`, `DELETE /vehicle-models/{id}`                         | Read, edit, or delete a model no sale uses (Admin)                     |
| `POST /vehicle-models/{id}/archive`, `/unarchive`                     | Archive or restore a model                                             |
| `POST /vehicle-models/{id}/versions`, `/colors`                       | Add a version or a color                                               |
| `PATCH`, `DELETE /vehicle-versions/{id}` and `/archive`, `/unarchive` | Manage a version                                                       |
| `PATCH`, `DELETE /vehicle-colors/{id}` and `/archive`, `/unarchive`   | Manage a color                                                         |
| `PUT`, `DELETE /vehicle-colors/{id}/images/{viewpoint}`               | Add, replace or remove one image of a color                            |
| `GET /catalog/selectable`                                             | What the sale form can offer                                           |

Catalog changes are for Admin and Manager; deleting is Admin only.

### Sales

| Method and path                      | Purpose                                                                    |
| ------------------------------------ | -------------------------------------------------------------------------- |
| `GET`, `POST /sales`                 | The sales workspace (search, filters, pagination) or start a sale          |
| `GET`, `PATCH`, `DELETE /sales/{id}` | Read, edit the notes, or delete a sale that never reached delivery (Admin) |
| `GET /sales/{id}/history`            | The sale's timeline, newest first                                          |
| `POST /sales/{id}/cancel`            | Cancel an active sale with a category and a text                           |
| `POST /sales/{id}/reopen`            | Reopen a cancelled sale (Manager, Admin)                                   |
| `POST /sales/{id}/reassign`          | Hand an active sale to another advisor (Manager, Admin)                    |

### Tasks and documents

| Method and path                                             | Purpose                                                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /sales/{id}/tasks`                                     | The 13 tasks of a sale                                                                                 |
| `GET /sales/{id}/tasks/{number}`                            | One task with its data, calculated values, documents, warnings and the actions available to the caller |
| `POST /sales/{id}/tasks/{number}/start`, `/complete`        | Move a task forward                                                                                    |
| `POST /sales/{id}/tasks/{number}/restart`, `/reopen`        | Undo progress (Manager, Admin)                                                                         |
| `PATCH /sales/{id}/tasks/{number}/data`, `/notes`           | Save the task's fields or notes                                                                        |
| `GET /sales/{id}/documents`                                 | Every document slot of a sale with its current file                                                    |
| `PUT`, `DELETE /sales/{id}/tasks/{number}/documents/{slot}` | Upload (replacing) or remove a file                                                                    |
| `GET /documents/{id}/download-url`                          | A short-lived signed address to download a file                                                        |

The task detail includes a `permissions` object (`canStart`, `canComplete`, `canEditData`, ...) so the interface
never has to re-derive the rules. The server still checks every request.

### Dashboard

`GET /dashboard/summary`, `/process`, `/market`, `/finance` (all staff), `/advisors` (Manager, Admin) and
`/system` (Admin). The service also decides what each role sees inside a tab.

### Customer portal

| Method and path                             | Purpose                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| `GET /portal/me`, `PUT /portal/me/password` | The customer's profile and password change                               |
| `GET /portal/sales`                         | The customer's purchases, newest first                                   |
| `GET /portal/sales/{id}`                    | One purchase in full, showing only customer-visible fields and documents |
| `GET /portal/documents/{id}/download-url`   | A signed address for one of the customer's files                         |

## Changing the API

1. Edit the handler and service in the matching `backend/internal/<module>` package.
2. Update `backend/api/openapi.yaml`. `go test ./cmd/api` fails if the file and the router disagree.
3. Regenerate the frontend types from `frontend/`: `npm run api:types`. CI-style check: `npm run api:types:check`.
