// Package dashboard answers the questions of the BI dashboard. It is read-only: it never writes, it only
// aggregates what the sales, tasks, payments and invoices modules already recorded, in the database.
//
// Two kinds of numbers live here, and the screens label them differently:
//   - Flow numbers (sales created, completed or cancelled, task timings, money moved) follow the period the
//     caller picked, using the date of the event itself.
//   - Snapshot numbers (active sales, tasks overdue now, money held in active sales) describe today and
//     ignore the period. Both kinds respect the sale filters (advisor, customer type, model, temperature).
//
// Amounts are USD strings with two decimals, like everywhere else in the API. They are recorded operational
// values: a value only counts once the task that confirms it is completed, and none of them is recognized
// revenue or an accounting figure.
package dashboard

import (
	"time"

	"github.com/google/uuid"
)

// Filter is what the caller asks for. Empty fields mean "no filter" (the period has defaults).
type Filter struct {
	// From and To are calendar dates (YYYY-MM-DD) in Lima time, both included. Empty means the last 90 days.
	From, To     string
	AdvisorID    *uuid.UUID
	CustomerType string
	Temperature  string
	ModelID      *uuid.UUID
	VersionID    *uuid.UUID
}

// Period echoes the dates that were actually used.
type Period struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// --- summary ---

// Summary is the first tab: how the business stands and what needs attention.
type Summary struct {
	Period      Period      `json:"period"`
	GeneratedAt time.Time   `json:"generatedAt"`
	Kpis        SummaryKpis `json:"kpis"`
	// Previous holds the same period figures for the period of the same length right before this one.
	Previous Comparison `json:"previous"`
	// TrendUnit is the time unit of each trend point: day, week or month, chosen from the length of the period.
	TrendUnit  string          `json:"trendUnit"`
	Trend      []TrendPoint    `json:"trend"`
	Milestones []MilestoneLoad `json:"milestones"`
	Attention  AttentionList   `json:"attention"`
}

// Comparison is the figures of the previous period, to compare the current ones with.
type Comparison struct {
	Period            Period   `json:"period"`
	CreatedInPeriod   int      `json:"createdInPeriod"`
	CompletedInPeriod int      `json:"completedInPeriod"`
	CancelledInPeriod int      `json:"cancelledInPeriod"`
	ClosingRate       *float64 `json:"closingRate"`
}

// SummaryKpis holds the headline numbers. The active sales and the three task counts are snapshots of today.
type SummaryKpis struct {
	ActiveSales       int `json:"activeSales"`
	CreatedInPeriod   int `json:"createdInPeriod"`
	CompletedInPeriod int `json:"completedInPeriod"`
	CancelledInPeriod int `json:"cancelledInPeriod"`
	// ClosingRate is completed / (completed + cancelled) in the period, as a percentage with one decimal.
	// It is null when nothing was completed or cancelled.
	ClosingRate      *float64 `json:"closingRate"`
	OverdueTasks     int      `json:"overdueTasks"`
	ApproachingTasks int      `json:"approachingTasks"`
	StalledTasks     int      `json:"stalledTasks"`
}

// TrendPoint is one day, week or month (Lima time) of the created, completed and cancelled sales.
type TrendPoint struct {
	Start     string `json:"start"` // YYYY-MM-DD: the day, the Monday of the week or the first of the month
	Created   int    `json:"created"`
	Completed int    `json:"completed"`
	Cancelled int    `json:"cancelled"`
}

// MilestoneLoad is the active sales in a milestone right now, split by how they are doing. The four parts add up
// to ActiveSales and use the same rules as the attention list: Overdue (the task in progress is past its due
// date), Approaching (it used 80% of its time), Stalled (the next task could start more than 48 hours ago and
// nobody started it) and OnTime for everything else.
type MilestoneLoad struct {
	Number      int    `json:"number"`
	Name        string `json:"name"`
	ActiveSales int    `json:"activeSales"`
	OnTime      int    `json:"onTime"`
	Approaching int    `json:"approaching"`
	Overdue     int    `json:"overdue"`
	Stalled     int    `json:"stalled"`
}

// Attention kinds.
const (
	KindOverdue     = "overdue"     // the task in progress is past its due date
	KindApproaching = "approaching" // the task in progress used 80% of its time and is not yet late
	KindStalled     = "stalled"     // the next task could start and nobody started it
)

// AttentionList is the sales that need someone today, the most urgent first. Total counts all of them; Items
// holds the first ones.
type AttentionList struct {
	Total int             `json:"total"`
	Items []AttentionItem `json:"items"`
}

// AttentionItem is one sale that needs attention.
type AttentionItem struct {
	SaleID       uuid.UUID  `json:"saleId"`
	SaleCode     string     `json:"saleCode"`
	CustomerName string     `json:"customerName"`
	Vehicle      string     `json:"vehicle"`
	AdvisorID    uuid.UUID  `json:"advisorId"`
	AdvisorName  string     `json:"advisorName"`
	TaskNumber   int        `json:"taskNumber"`
	TaskName     string     `json:"taskName"`
	Kind         string     `json:"kind"`
	DueDate      *time.Time `json:"dueDate"`
	// WaitingSince is when a stalled task became eligible to start; null for the other kinds.
	WaitingSince *time.Time `json:"waitingSince"`
}

// --- process ---

// Process is the tab about how the work flows: pace, deadline compliance, rework, and where tasks wait and work.
type Process struct {
	Period      Period          `json:"period"`
	GeneratedAt time.Time       `json:"generatedAt"`
	Kpis        ProcessKpis     `json:"kpis"`
	Previous    ProcessPrevious `json:"previous"`
	Tasks       []TaskStats     `json:"tasks"`
}

// ProcessKpis are the headline numbers of the period.
type ProcessKpis struct {
	// TasksCompleted counts every task completed in the period, with or without a deadline.
	TasksCompleted int `json:"tasksCompleted"`
	// CycleSampleSize is the sales completed in the period, and CycleMedianDays how long they took from being
	// created to being completed.
	CycleSampleSize int      `json:"cycleSampleSize"`
	CycleMedianDays *float64 `json:"cycleMedianDays"`
	// OnTimeTasks and LateTasks split the completed tasks that have a deadline: before it (early or already past
	// 80% of the time) or after it. OnTimeRate is the share completed on time.
	OnTimeTasks int      `json:"onTimeTasks"`
	LateTasks   int      `json:"lateTasks"`
	OnTimeRate  *float64 `json:"onTimeRate"`
	// Reprocesses counts the tasks that were reopened or corrected after being completed, once each.
	Reprocesses int `json:"reprocesses"`
}

// ProcessPrevious is the same figures for the previous period, to compare with.
type ProcessPrevious struct {
	Period          Period   `json:"period"`
	TasksCompleted  int      `json:"tasksCompleted"`
	CycleMedianDays *float64 `json:"cycleMedianDays"`
	OnTimeRate      *float64 `json:"onTimeRate"`
	Reprocesses     int      `json:"reprocesses"`
}

// ActiveLoad is the active sales whose current task is a given one, split by how they are doing (the same
// rules as the attention list). A snapshot of today.
type ActiveLoad struct {
	Total       int `json:"total"`
	OnTime      int `json:"onTime"`
	Approaching int `json:"approaching"`
	Overdue     int `json:"overdue"`
	Stalled     int `json:"stalled"`
}

// TaskStats is one of the 13 tasks. Active is a snapshot; the rest follow the period (tasks completed in it).
type TaskStats struct {
	Number            int        `json:"number"`
	Name              string     `json:"name"`
	Milestone         int        `json:"milestone"`
	RecommendedHours  *int       `json:"recommendedHours"` // null when the task has no deadline
	Active            ActiveLoad `json:"active"`
	CompletedInPeriod int        `json:"completedInPeriod"`
	// MedianWorkHours is started to completed; MedianWaitHours is eligible to started (time spent waiting for
	// someone to begin).
	MedianWorkHours *float64 `json:"medianWorkHours"`
	MedianWaitHours *float64 `json:"medianWaitHours"`
	// Early are completions before 80% of the time, Approaching those after 80% but before the deadline and Late
	// those after it. Tasks without a deadline have none of them.
	Early       int      `json:"early"`
	Approaching int      `json:"approaching"`
	Late        int      `json:"late"`
	OnTimeRate  *float64 `json:"onTimeRate"`
}

// --- market ---

// Market is the tab about what is being sold and to whom. It looks at the sales created in the period.
type Market struct {
	Period      Period    `json:"period"`
	GeneratedAt time.Time `json:"generatedAt"`
	Models      []MixItem `json:"models"`
	Versions    []MixItem `json:"versions"`
	Colors      []MixItem `json:"colors"`
	// Categories counts a sale once per category of its model, and a model can have several, so the bars may add
	// up to more than the sales created.
	Categories    []MixItem          `json:"categories"`
	CustomerTypes []MixItem          `json:"customerTypes"`
	Temperatures  []TemperatureStats `json:"temperatures"`
	Distinct      MarketDistinct     `json:"distinct"`
	// Previous is the same four counts for the period of the same length right before this one.
	Previous      MarketPrevious `json:"previous"`
	Cancellations Cancellations  `json:"cancellations"`
}

// MarketPrevious is the distinct counts of the previous period, to compare the current ones with.
type MarketPrevious struct {
	Period   Period         `json:"period"`
	Distinct MarketDistinct `json:"distinct"`
}

// MarketDistinct is how many different models, versions, colors and customers the sales created in the period
// had, whatever their state today. Colors are told apart by name, ignoring case.
type MarketDistinct struct {
	Models    int `json:"models"`
	Versions  int `json:"versions"`
	Colors    int `json:"colors"`
	Customers int `json:"customers"`
}

// Cancellations are the sales cancelled in the period.
type Cancellations struct {
	Total      int             `json:"total"`
	ByCategory []CategoryCount `json:"byCategory"`
	ByTask     []TaskCount     `json:"byTask"`
}

// CategoryCount is cancellations of one reason. Amount is the sum of the quoted final price of those sales (zero
// for the ones cancelled before their quotation).
type CategoryCount struct {
	Category string `json:"category"`
	Count    int    `json:"count"`
	Amount   string `json:"amount"`
}

// TaskCount is cancellations that happened while a given task was the current one, with the same Amount as
// CategoryCount.
type TaskCount struct {
	Number int    `json:"number"`
	Name   string `json:"name"`
	Count  int    `json:"count"`
	Amount string `json:"amount"`
}

// MixItem is a group of sales (one model, one color...) with how they stand today.
type MixItem struct {
	Key       string `json:"key"`
	Label     string `json:"label"`
	Total     int    `json:"total"`
	Active    int    `json:"active"`
	Completed int    `json:"completed"`
	Cancelled int    `json:"cancelled"`
}

// TemperatureStats is how sales of a temperature ended up. ClosingRate is completed / (completed + cancelled)
// among the sales created in the period that are already resolved.
type TemperatureStats struct {
	Temperature string   `json:"temperature"`
	Total       int      `json:"total"`
	Active      int      `json:"active"`
	Completed   int      `json:"completed"`
	Cancelled   int      `json:"cancelled"`
	ClosingRate *float64 `json:"closingRate"`
}

// --- finance ---

// Finance is the tab about recorded amounts.
type Finance struct {
	Period      Period         `json:"period"`
	GeneratedAt time.Time      `json:"generatedAt"`
	Pipeline    PipelineMoney  `json:"pipeline"`
	Completed   CompletedMoney `json:"completed"`
	Cash        CashFlow       `json:"cash"`
	Invoices    []InvoiceTotal `json:"invoices"`
	// TrendUnit is the time unit of each trend point (day, week or month), chosen from the length of the period
	// like the evolution of the summary tab.
	TrendUnit string          `json:"trendUnit"`
	Trend     []MoneyPoint    `json:"trend"`
	Cancelled CancelledMoney  `json:"cancelled"`
	Previous  FinancePrevious `json:"previous"`
}

// CancelledMoney is the sales cancelled in the period and the quoted value they carried (the ones cancelled
// before their quotation carried none).
type CancelledMoney struct {
	Sales       int    `json:"sales"`
	QuotedValue string `json:"quotedValue"`
}

// FinancePrevious is the figures of the period flows for the period of the same length right before this one.
// Cash holds the same fields as the current one, but only the ones that follow the period mean something here.
type FinancePrevious struct {
	Period    Period         `json:"period"`
	Completed CompletedMoney `json:"completed"`
	Cancelled CancelledMoney `json:"cancelled"`
	Cash      CashFlow       `json:"cash"`
	Invoices  []InvoiceTotal `json:"invoices"`
}

// PipelineMoney is the money of the active sales whose quotation (task 1) is completed. A snapshot of today.
// The commission is final once task 3 is completed and provisional before.
type PipelineMoney struct {
	Sales                 int    `json:"sales"`
	QuotedValue           string `json:"quotedValue"`
	FinalCommission       string `json:"finalCommission"`
	ProvisionalCommission string `json:"provisionalCommission"`
	// AwaitingPayment is the active sales whose customer payment (task 4) is not completed, with their quoted
	// value: what is left to collect.
	AwaitingPaymentSales int    `json:"awaitingPaymentSales"`
	AwaitingPaymentValue string `json:"awaitingPaymentValue"`
	// ToyotaDue is the active sales the customer already paid (task 4 completed) and that were not yet paid to
	// Toyota (task 5 not completed), with the final Toyota amount: what is left to pay.
	ToyotaDueSales int    `json:"toyotaDueSales"`
	ToyotaDueValue string `json:"toyotaDueValue"`
}

// CompletedMoney is the money of the sales completed in the period.
type CompletedMoney struct {
	Sales             int    `json:"sales"`
	QuotedValue       string `json:"quotedValue"`
	Commission        string `json:"commission"`
	AverageCommission string `json:"averageCommission"`
	Accessories       string `json:"accessories"`
	ReleaseProcessing string `json:"releaseProcessing"`
	ToyotaAmount      string `json:"toyotaAmount"`
	// CommissionVariance is the final commission minus the initial one, summed over these sales: negative when
	// the liquidation lowered what was expected.
	CommissionVariance string `json:"commissionVariance"`
	// CommissionVariationSales is how many of these sales ended with a final commission different from the
	// initial one.
	CommissionVariationSales int `json:"commissionVariationSales"`
}

// CashFlow is the money recorded as received from customers (task 4) and paid to Toyota (task 5). MoneyIn,
// MoneyOut, Net and PaymentMismatches follow the period (by payment date); the two "held" amounts are snapshots.
type CashFlow struct {
	MoneyIn           string `json:"moneyIn"`
	MoneyOut          string `json:"moneyOut"`
	Net               string `json:"net"`
	PaymentMismatches int    `json:"paymentMismatches"`
	// MismatchAmount is how far those payments are from the expected amount, adding each one's absolute
	// difference so that an excess and a shortfall do not cancel out.
	MismatchAmount    string `json:"mismatchAmount"`
	HeldInActiveSales string `json:"heldInActiveSales"`
	InCancelledSales  string `json:"inCancelledSales"`
}

// InvoiceTotal is the official invoices of one kind dated in the period, once task 6 is completed.
type InvoiceTotal struct {
	Kind       string `json:"kind"`
	Count      int    `json:"count"`
	Amount     string `json:"amount"`
	Mismatches int    `json:"mismatches"` // invoices whose amount differs from the expected one
	// MismatchAmount is the sum of the absolute differences of those invoices.
	MismatchAmount string `json:"mismatchAmount"`
	// StdDev is the standard deviation of the amounts of the invoices of this kind, taking the invoices of the
	// period as the whole population (zero with a single invoice).
	StdDev string `json:"stdDev"`
}

// MoneyPoint is one day, week or month (Lima time) of the money received and paid out (by payment date) and of
// what Grupo Pana invoiced (by invoice date) in its three own kinds. The invoice of Toyota is left out: it is not
// income of Grupo Pana.
type MoneyPoint struct {
	Start               string `json:"start"` // YYYY-MM-DD: the day, the Monday of the week or the first of the month
	MoneyIn             string `json:"moneyIn"`
	MoneyOut            string `json:"moneyOut"`
	InvoicedCommission  string `json:"invoicedCommission"`
	InvoicedAccessories string `json:"invoicedAccessories"`
	InvoicedRelease     string `json:"invoicedRelease"`
}

// --- advisors ---

// Advisors is the tab that compares the sales team. Only Managers and Admins can read it.
type Advisors struct {
	Period      Period       `json:"period"`
	GeneratedAt time.Time    `json:"generatedAt"`
	Items       []AdvisorRow `json:"items"`
}

// AdvisorRow is one advisor. ActiveSales and the four Active* parts are snapshots of today (the parts add up to
// ActiveSales and use the same rules as the milestone chart of the summary); the rest follow the period.
type AdvisorRow struct {
	AdvisorID         uuid.UUID `json:"advisorId"`
	Name              string    `json:"name"`
	IsActive          bool      `json:"isActive"`
	HasPhoto          bool      `json:"hasPhoto"`
	ActiveSales       int       `json:"activeSales"`
	ActiveOnTime      int       `json:"activeOnTime"`
	ActiveApproaching int       `json:"activeApproaching"`
	ActiveOverdue     int       `json:"activeOverdue"`
	ActiveStalled     int       `json:"activeStalled"`
	CreatedInPeriod   int       `json:"createdInPeriod"`
	CompletedInPeriod int       `json:"completedInPeriod"`
	CancelledInPeriod int       `json:"cancelledInPeriod"`
	ClosingRate       *float64  `json:"closingRate"`
	MedianCycleDays   *float64  `json:"medianCycleDays"`
	OverdueTasks      int       `json:"overdueTasks"`
	// TasksCompleted are the tasks completed in the period on the advisor's sales. TasksCompletedLate are the
	// ones completed past their deadline. TasksOnTimeRate is the share completed in time (early or approaching,
	// but not overdue) among those that have a recommended duration; null when none of them has one.
	TasksCompleted     int      `json:"tasksCompleted"`
	TasksCompletedLate int      `json:"tasksCompletedLate"`
	TasksOnTimeRate    *float64 `json:"tasksOnTimeRate"`
	PipelineValue      string   `json:"pipelineValue"`
	// CompletedValue is the quoted final price of the sales completed in the period.
	CompletedValue string `json:"completedValue"`
	Commission     string `json:"commission"`
}

// --- system ---

// System is the Admin-only tab about the platform itself. It ignores the sale filters.
type System struct {
	Period        Period            `json:"period"`
	GeneratedAt   time.Time         `json:"generatedAt"`
	Staff         StaffStats        `json:"staff"`
	Notifications NotificationStats `json:"notifications"`
	Security      SecurityStats     `json:"security"`
}

// StaffStats counts the employees (the system actor is not one).
type StaffStats struct {
	Admins    int `json:"admins"`
	Managers  int `json:"managers"`
	Advisors  int `json:"advisors"`
	Inactive  int `json:"inactive"`
	LockedNow int `json:"lockedNow"`
}

// NotificationStats is the email outbox. PendingNow is a snapshot; the rest count notifications queued in the period.
type NotificationStats struct {
	PendingNow      int        `json:"pendingNow"`
	OldestPendingAt *time.Time `json:"oldestPendingAt"`
	Sent            int        `json:"sent"`
	Failed          int        `json:"failed"`
	Skipped         int        `json:"skipped"`
	// FailedByType splits Failed by notification type, the most frequent first. It is empty when none failed.
	FailedByType []FailedType `json:"failedByType"`
}

// FailedType is the failed emails of one notification type (sale_assigned, milestone_task_1...).
type FailedType struct {
	Type  string `json:"type"`
	Count int    `json:"count"`
}

// SecurityStats counts employee sign-in events in the period.
type SecurityStats struct {
	SuccessfulLogins int `json:"successfulLogins"`
	FailedLogins     int `json:"failedLogins"`
	LockedAttempts   int `json:"lockedAttempts"`
	PasswordResets   int `json:"passwordResets"`
}
