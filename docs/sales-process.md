# Sales process

Every sale in EndosoFlow follows the same fixed sequence of **13 tasks**, grouped into **6 milestones**. The
sequence, its rules and the Spanish texts shown in the interface are defined in the database
(`backend/db/migrations/0012_seed_reference_data.sql`) and enforced by the `tasks` package and database
triggers.

![The sales process](diagrams/en/05-sales-process.png)

## Sale states

| State       | Meaning                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `active`    | The sale is in progress.                                                                                                                                                                                                               |
| `completed` | Task 13 was completed. This happens automatically.                                                                                                                                                                                     |
| `cancelled` | The sale was cancelled with a category (customer withdrew, payment or financing failed, unit unavailable, due diligence finding, registration error, other). A Manager (if it was cancelled at task 1 to 6) or an Admin can reopen it. |

A sale also has a **temperature** (`hot`, `warm`, `cold`), set when it is created. The customer, vehicle and
temperature never change after creation; the customer and vehicle data are stored as snapshots so later catalog
or customer edits do not rewrite history.

The sale form offers only active vehicle versions and colors from the catalog.

## Milestones and tasks

| Milestone                          | #   | Task                    | Notes                                                                                                                                                                                               |
| ---------------------------------- | --- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Quotation and documentation** | 1   | Vehicle quotation       | Four initial USD amounts (payment to Toyota, Grupo Pana commission, accessories, release procedure); the final quoted price is their sum. Quotation as PDF (customer-visible) and Excel (internal). |
|                                    | 2   | Customer due diligence  | Identity of the signer, customer knowledge declaration, PEP status and DDC regime. A power of attorney is required unless the customer is a diplomat.                                               |
| **2. Assignment and payment**      | 3   | Unit settlement         | Assigns the serial number and VIN (unique across active and completed sales) and fixes the final amount payable to Toyota. The commission is calculated and must be greater than zero.              |
|                                    | 4   | Payment to Grupo Pana   | Bank, date, operation number (unique per bank), amount and voucher. A difference from the quoted price needs a written reason.                                                                      |
| **3. Official invoicing**          | 5   | Payment to Toyota       | Internal payment record. The amount should match the one set in task 3, otherwise a reason is required.                                                                                             |
|                                    | 6   | Invoicing               | Four official invoices (Toyota, commission, accessories, release procedure) with number (for example `F001-000123`), date, amount and PDF. Invoice numbers cannot repeat.                           |
| **4. Customs procedures**          | 7   | Endorsed documents      | Upload the official endorsed documents.                                                                                                                                                             |
|                                    | 8   | Customs clearance       | Deposit order, DAM number (unique), customs office (Callao marítima or Chancay), control channel (green, orange or red) and customs certificate.                                                    |
| **5. Release and plates**          | 9   | Release procedure       | Assigns the person responsible for the release and tracks the period.                                                                                                                               |
|                                    | 10  | Registration and plates | Final license plate (unique, 6 characters), registration date and the TIVe document. Visible to the customer.                                                                                       |
| **6. Preparation and delivery**    | 11  | Transfer to PDS         | Date the vehicle moves to the pre-delivery inspection center. Visible to the customer.                                                                                                              |
|                                    | 12  | Equipment               | Service order number and PDF, and the date the accessories were installed. Only the date is visible to the customer.                                                                                |
|                                    | 13  | Vehicle delivery        | Delivery date and the signed delivery record. Optionally the date of the transfer to Surquillo (internal). Completing it marks the sale as completed.                                               |

Milestone states are derived, never stored: a milestone is completed when all its tasks are, in progress when it
holds the current task, and pending otherwise.

## Task rules

- Tasks are `pending`, `in_progress` or `completed`.
- A task can start only when the previous one is completed and no other task is in progress, so a sale always
  has at most one task in progress, always the next one after the completed ones.
- Each task has its own data form. Data is saved while the task is in progress, and the task can be completed
  only when its fields and required documents are in place.
- Editing a **completed** task is allowed as a correction and requires a written reason.
- A Manager or Admin can put the task in progress back to `pending` (**restart**) or reopen the last completed
  task (**reopen**).
- Each task also has free-text notes.

## Documents

Each task owns document **slots** (19 in total). A slot accepts a PDF or an Excel file, as defined for it, up to
10 MB. Some slots are visible to the customer in the portal and some are internal. A slot is either always
required or conditional (the power of attorney is required unless the customer is a diplomat).

| Task | Slots (customer-visible marked with ✓)                                                      |
| ---- | ------------------------------------------------------------------------------------------- |
| 1    | Quotation PDF ✓, quotation Excel                                                            |
| 2    | Signer identity scan ✓, customer knowledge declaration ✓, power of attorney ✓ (conditional) |
| 3    | Unit settlement                                                                             |
| 4    | Grupo Pana payment voucher ✓                                                                |
| 5    | Toyota payment voucher, Toyota payment confirmation                                         |
| 6    | Four invoices ✓ (Toyota, commission, accessories, release procedure)                        |
| 7    | Endorsed documents                                                                          |
| 8    | Deposit order, customs certificate                                                          |
| 10   | TIVe ✓                                                                                      |
| 12   | Service order                                                                               |
| 13   | Signed delivery record ✓                                                                    |

Files can be added or replaced wherever the task data can be edited, but can be removed only while the task is in
progress, so a completed task is never left without a required file.

## Deadlines (SLA)

Some tasks have a recommended duration and a reminder interval, both in elapsed calendar hours.

| Task                        | Duration | Reminder every |
| --------------------------- | -------- | -------------- |
| 2. Customer due diligence   | 72 h     | 12 h           |
| 3. Unit settlement          | 288 h    | 24 h           |
| 7. Endorsed documents       | 240 h    | 24 h           |
| 8. Customs clearance        | 288 h    | 24 h           |
| 9. Release procedure        | 720 h    | 48 h           |
| 10. Registration and plates | 360 h    | 24 h           |

The due date is the start time plus the duration. When a task is completed, its **phase** is computed from the
timestamps only:

| Phase               | When it was completed                            |
| ------------------- | ------------------------------------------------ |
| `early`             | Before 80% of the duration had passed            |
| `in_approaching`    | From 80% of the duration up to the due date      |
| `overdue`           | After the due date, within one reminder interval |
| `recurring_overdue` | One reminder interval or more after the due date |
| `not_applicable`    | The task has no duration                         |

Warning and overdue reminders are sent by email through the notification system.

## Roles and permissions

| Action                                                                 |                  Advisor                   |                 Manager                 |                                          Admin                                           |
| ---------------------------------------------------------------------- | :----------------------------------------: | :-------------------------------------: | :--------------------------------------------------------------------------------------: |
| See sales and customers                                                |                  Own only                  |                   All                   |                                           All                                            |
| Create a sale                                                          |               For themselves               |         For any active advisor          |                                  For any active advisor                                  |
| Start, edit and complete tasks                                         |                 Own sales                  |                   All                   |                                           All                                            |
| Cancel an active sale                                                  | Own sale, while the current task is 1 to 3 |    While the current task is 1 to 6     |                                        Any stage                                         |
| Reopen a cancelled sale                                                |                                            | Only if it was cancelled at task 1 to 6 |                                          Always                                          |
| Reassign a sale to another advisor                                     |                                            |                    ✓                    |                                            ✓                                             |
| Restart or reopen a task                                               |                                            |                    ✓                    |                                            ✓                                             |
| Manage the catalog (create, edit, archive)                             |                                            |                    ✓                    |                                            ✓                                             |
| Deactivate or reactivate customers                                     |                                            |                    ✓                    |                                            ✓                                             |
| Permanently delete a sale, customer, model, version, color or employee |                                            |                                         | ✓ (a sale only if it never reached delivery; the others only if nothing depends on them) |
| Manage employees                                                       |                                            |                                         |                                            ✓                                             |
| Dashboard: summary, process, market, finance                           |                     ✓                      |                    ✓                    |                                            ✓                                             |
| Dashboard: advisors                                                    |                                            |                    ✓                    |                                            ✓                                             |
| Dashboard: system                                                      |                                            |                                         |                                            ✓                                             |

An advisor who asks for a sale or customer outside their scope gets a "not found" answer, as if it did not
exist. The exact roles allowed on each endpoint are listed in the summaries of
[`backend/api/openapi.yaml`](../backend/api/openapi.yaml).

## Notifications

Customers and employees are notified by email at key moments: account activation and password reset, a sale being
created, completion of certain tasks (1, 3, 6, 7, 10, 11 and 13), a change of advisor, an advisor receiving or
losing a sale, and SLA warnings and overdue reminders.
