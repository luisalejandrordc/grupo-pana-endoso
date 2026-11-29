package main

import (
	"context"
	"endosoflow/internal/notifications"
	"endosoflow/internal/tasks"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// stamped is the application's notification writer plus one fix: the outbox takes its created_at from the
// database clock, which would stamp every seeded notification with the moment the seed runs. After each call it
// moves the rows that the call just queued to the simulated time.
//
// Rows queued inside a transaction all carry that transaction's now(), and nothing else does, so "created_at =
// now()" picks out exactly the rows this call added.
type stamped struct {
	notifications.Writer
	clk *clock
}

func (n stamped) restamp(ctx context.Context, q tasks.Querier) error {
	at := n.clk.Now()
	_, err := q.Exec(ctx, `UPDATE notification_logs SET created_at = $1, next_attempt_at = $1 WHERE created_at = now()`, at)
	return err
}

func (n stamped) TaskCompleted(ctx context.Context, q tasks.Querier, saleID, taskID uuid.UUID, taskNumber int) error {
	if err := n.Writer.TaskCompleted(ctx, q, saleID, taskID, taskNumber); err != nil {
		return err
	}
	return n.restamp(ctx, q)
}

func (n stamped) SaleCreated(ctx context.Context, q tasks.Querier, saleID, advisorID, createdBy uuid.UUID) error {
	if err := n.Writer.SaleCreated(ctx, q, saleID, advisorID, createdBy); err != nil {
		return err
	}
	return n.restamp(ctx, q)
}

func (n stamped) AdvisorChanged(ctx context.Context, q tasks.Querier, saleID, previous, next uuid.UUID) error {
	if err := n.Writer.AdvisorChanged(ctx, q, saleID, previous, next); err != nil {
		return err
	}
	return n.restamp(ctx, q)
}

func (n stamped) EmployeeActivation(ctx context.Context, tx pgx.Tx, id uuid.UUID, email string) error {
	if err := n.Writer.EmployeeActivation(ctx, tx, id, email); err != nil {
		return err
	}
	return n.restamp(ctx, tx)
}

func (n stamped) EmployeeActivated(ctx context.Context, tx pgx.Tx, id uuid.UUID, email string) error {
	if err := n.Writer.EmployeeActivated(ctx, tx, id, email); err != nil {
		return err
	}
	return n.restamp(ctx, tx)
}

func (n stamped) EmployeePasswordReset(ctx context.Context, tx pgx.Tx, id uuid.UUID, email string) error {
	if err := n.Writer.EmployeePasswordReset(ctx, tx, id, email); err != nil {
		return err
	}
	return n.restamp(ctx, tx)
}

func (n stamped) CustomerActivation(ctx context.Context, tx pgx.Tx, id uuid.UUID, email string) error {
	if err := n.Writer.CustomerActivation(ctx, tx, id, email); err != nil {
		return err
	}
	return n.restamp(ctx, tx)
}

func (n stamped) CustomerActivated(ctx context.Context, tx pgx.Tx, id uuid.UUID, email string) error {
	if err := n.Writer.CustomerActivated(ctx, tx, id, email); err != nil {
		return err
	}
	return n.restamp(ctx, tx)
}

func (n stamped) CustomerPasswordReset(ctx context.Context, tx pgx.Tx, id uuid.UUID, email string) error {
	if err := n.Writer.CustomerPasswordReset(ctx, tx, id, email); err != nil {
		return err
	}
	return n.restamp(ctx, tx)
}

var sendErrors = []string{
	"apps script: HTTP 500",
	"smtp: 421 4.7.0 Try again later",
	"tiempo de espera agotado al enviar el correo",
}

// finishNotifications gives every seeded notification the outcome the dispatcher would have left: almost all
// sent a few seconds after they were queued, a few skipped or failed for good. Nothing stays pending unless
// -pending asks for it, because a running API would try to send those.
func (s *seeder) finishNotifications() error {
	real := make([]string, 0, len(s.realEmails))
	for email := range s.realEmails {
		real = append(real, email)
	}
	rows, err := s.pool.Query(s.ctx, `SELECT id, created_at, lower(recipient_email) = ANY($3) FROM notification_logs
		WHERE recipient_email LIKE '%@' || $1 OR recipient_email LIKE '%@' || $2 OR lower(recipient_email) = ANY($3)
		ORDER BY created_at DESC, id`, employeeDomain, customerDomain, real)
	if err != nil {
		return err
	}
	type row struct {
		id   uuid.UUID
		at   time.Time
		real bool
	}
	var all []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.at, &r.real); err != nil {
			rows.Close()
			return err
		}
		all = append(all, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	batch := &pgx.Batch{}
	for i, r := range all {
		switch {
		case i < s.opts.pending && !r.real:
			// Newest first: these stay as queued.
		case !r.real && s.rng.chance(0.03):
			batch.Queue(`UPDATE notification_logs SET status = 'skipped', attempt_count = 0, last_error = $2, dispatched_at = NULL WHERE id = $1`,
				r.id, "el destinatario no está en la lista permitida de este entorno")
		case !r.real && s.rng.chance(0.025):
			batch.Queue(`UPDATE notification_logs SET status = 'failed', attempt_count = 5, last_error = $2, dispatched_at = NULL WHERE id = $1`,
				r.id, pick(s.rng, sendErrors))
		default:
			attempts := 1
			if s.rng.chance(0.08) {
				attempts = 2
			}
			batch.Queue(`UPDATE notification_logs SET status = 'sent', attempt_count = $2, last_error = NULL, dispatched_at = $3 WHERE id = $1`,
				r.id, attempts, r.at.Add(hours(s.rng.between(4, 80)/3600)))
		}
	}
	results := s.pool.SendBatch(s.ctx, batch)
	defer results.Close()
	for range all {
		if _, err := results.Exec(); err != nil {
			return err
		}
	}
	s.stats.notifications = len(all)
	return nil
}
