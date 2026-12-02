# BI dashboard

The dashboard is a read-only view over what the sales, tasks, payments and invoices modules already record.
Backend: `backend/internal/dashboard` (one endpoint per tab, `GET /api/v1/dashboard/{summary|process|market|finance|advisors|system}`).
Frontend: `frontend/apps/web/src/features/dashboard`, the **Panel** item of the menu.

## Rules every number follows

- **Flow vs snapshot.** Flow numbers follow the chosen period and use the date of the event itself (sale created,
  completed or cancelled; task completed; payment or invoice dated). Snapshot numbers describe today and ignore the
  period; the screens mark them **Hoy**. Both respect the sale filters.
- **Period.** Calendar dates in Lima time, both ends included. Default: the last 90 days. Maximum: three years.
- **By current state.** A sale cancelled and then reopened is not counted as cancelled.
- **Money is recorded, not accounting.** A value counts only once the task that confirms it is completed: task 1
  (quotation), task 3 (final commission), task 4 (money received), task 5 (money paid to Toyota), task 6 (invoices).
  Amounts travel as two-decimal strings. None of them is recognized revenue.
- **Roles.** An Advisor is always limited to their own sales on the server (the `advisorId` filter cannot widen it) and
  sees their own money. `advisors` is for Managers and Admins; `system` is for Admins only.

## Definitions

| Number                                      | Definition                                                                                                                                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Closing rate                                | completed ÷ (completed + cancelled), both by event date in the period                                                                                                                                                                                                    |
| Cycle time                                  | `completed_at − created_at` of the sales completed in the period (median and 90th percentile)                                                                                                                                                                            |
| Task work time                              | `completed_at − started_at` of the tasks completed in the period (median)                                                                                                                                                                                                |
| Task wait time                              | `started_at − eligible_at`: time a task could start but nobody started it (median)                                                                                                                                                                                       |
| On-time rate                                | completions in phase `early` or `in_approaching` ÷ completions in any SLA phase. Only tasks 2, 3 and 7–10 have an SLA                                                                                                                                                    |
| Overdue / approaching                       | task in progress past its due date / past 80% of its time and not yet late                                                                                                                                                                                               |
| Stalled ("Sin iniciar")                     | next task eligible for more than 48 hours and still pending                                                                                                                                                                                                              |
| In time ("En plazo")                        | an active sale that is none of the three above, including tasks that have no deadline                                                                                                                                                                                    |
| Sales per milestone                         | each active sale sits in the milestone of its current task and is classed with the four rules above, so the four parts add up to the active sales and match the "Ahora" cards                                                                                            |
| Previous period                             | the period of the same length that ends the day before the chosen one starts. The period cards show the percentage change against it and its value; no percentage is shown when the earlier value is zero                                                                |
| Trend unit                                  | by day up to 14 days, by week (starting Monday) up to 120 days, by month beyond that; the server picks it and returns it as `trendUnit`                                                                                                                                  |
| Reprocesses                                 | tasks reopened (`REOPENED`) or corrected after completion (`CORRECTED`) in the period, each task once. The extra `REOPENED` event that reopening a completed sale logs on the sale itself is not counted                                                                 |
| Tasks completed                             | every task completed in the period, with or without a deadline                                                                                                                                                                                                           |
| Plazos cumplidos                            | tasks with a deadline completed before it (phase `early` or `in_approaching`) ÷ all tasks with a deadline completed in the period (adding `overdue` and `recurring_overdue`)                                                                                             |
| Bottleneck, by task                         | the active sales grouped by their current task and classed with the same four rules as the "Ahora" cards                                                                                                                                                                 |
| Bottleneck, times                           | per task, the median wait and the median work of the tasks completed in the period, with the recommended duration drawn as a line when the task has one                                                                                                                  |
| Advisor: active sales by state              | each advisor's active sales classed by their current task with the same rules as "Sales per milestone" (on time, approaching, overdue, not started); the four parts add up to the advisor's active sales and are a snapshot of today                                     |
| Advisor: tasks completed                    | tasks completed in the period on the advisor's sales (the sale's assigned advisor, like every other number of the team tab)                                                                                                                                              |
| Advisor: tasks on time                      | among those with a recommended duration (tasks 2, 3 and 7–10), the share completed in phase `early` or `in_approaching`; the overdue ones count as late. Null when none has a deadline                                                                                   |
| Advisor: completed value                    | sum of the quoted final price of the sales completed in the period                                                                                                                                                                                                       |
| Market: models, versions, colors, customers | how many different ones the sales created in the period had, whatever their state today (colors are told apart by name, ignoring case). Created, not "in play": an old active sale says nothing about this period's demand, and it is the same set the charts below show |
| Market: categories                          | like the model chart, but a sale counts once per category of its model, so the bars can add up to more than the sales created                                                                                                                                            |
| Market: temperature pie                     | share of the sales created in the period by temperature                                                                                                                                                                                                                  |
| Failed emails by type                       | emails in `failed` status queued in the period, grouped by `notification_type`; the chart is hidden when none failed                                                                                                                                                     |
| Reopened tasks                              | `REOPENED` events on tasks in the period                                                                                                                                                                                                                                 |
| Temperature closing rate                    | among sales created in the period that are already resolved: completed ÷ (completed + cancelled). It lags: it changes while the rest finish                                                                                                                              |
| Commission (pipeline)                       | final when task 3 is completed, provisional (initial) before                                                                                                                                                                                                             |
| Held in active sales                        | received from customers minus paid to Toyota, on active sales                                                                                                                                                                                                            |

## Changing it

- A new number is a query in `repository.go`, a field in `types.go` and in `api/openapi.yaml`; run `npm run api:types`.
- Every query takes its sale conditions from `Filter.where`, so the filters and the Advisor scope mean the same everywhere.
- The connection pool is small (5), so a request runs at most 2 queries at a time (`maxParallel`).
