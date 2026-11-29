package main

import (
	"fmt"
	"sort"
	"strings"
	"time"
)

// report prints a summary of the seeding process, including execution timings,
// employee and customer credentials, created records, and validation metrics.
func (s *seeder) report(took time.Duration) {
	fmt.Printf("\nSeed ready in %s. Every account uses the password %q.\n", formatDuration(took), s.opts.password)
	if len(s.timings) > 0 {
		parts := make([]string, 0, len(s.timings))
		for _, t := range s.timings {
			parts = append(parts, t.name+" "+formatDuration(t.took))
		}
		fmt.Printf("Time per step: %s\n", strings.Join(parts, " · "))
	}

	fmt.Println("\nEmployees (sign in with document + password):")
	for _, m := range s.team {
		status := ""
		if m.spec.real != nil {
			status = "  (real data from the staff file)"
		}
		if m.leaveAt != nil {
			status = "  (left the company: inactive)"
		}
		fmt.Printf("  %-32s %-3s %-12s %s%s\n", m.name, m.spec.documentType(), m.spec.doc, m.spec.role, status)
	}

	var active, pending []*client
	for _, c := range s.clients {
		switch {
		case c.active:
			active = append(active, c)
		case c.created:
			pending = append(pending, c)
		}
	}
	sort.SliceStable(active, func(a, b int) bool { return active[a].uses > active[b].uses })
	fmt.Printf("\nCustomer portal: %d customers can sign in (document type + number + password). Most active:\n", len(active))
	for i, c := range active {
		if i == 6 {
			break
		}
		fmt.Printf("  %-44s %-4s %-12s %d sales\n", c.name, c.spec.in.DocumentType, c.spec.in.DocumentNumber, c.uses)
	}
	if len(pending) > 0 {
		names := make([]string, 0, len(pending))
		for _, c := range pending {
			names = append(names, c.name)
		}
		fmt.Printf("Pending activation (welcome email not opened yet): %s\n", strings.Join(names, ", "))
	}

	fmt.Printf("\nCreated: %d employees, %d customers, %d models, %d sales (%d completed, %d cancelled), %d tasks completed, %d documents.\n",
		s.stats.employees, s.stats.customers, len(s.cars), s.stats.sales, s.stats.completed, s.stats.cancelled, s.stats.tasks, s.stats.documents)

	var reopened, payMismatch, invMismatch int
	_ = s.pool.QueryRow(s.ctx, `SELECT count(*) FROM audit_logs WHERE action = 'REOPENED' AND entity_type = 'task_instance'`).Scan(&reopened)
	_ = s.pool.QueryRow(s.ctx, `SELECT count(*) FROM sale_payments WHERE mismatch_reason IS NOT NULL`).Scan(&payMismatch)
	_ = s.pool.QueryRow(s.ctx, `SELECT count(*) FROM sale_invoices WHERE mismatch_reason IS NOT NULL`).Scan(&invMismatch)
	fmt.Printf("  Reopened tasks %d · payment mismatches %d · invoice mismatches %d\n", reopened, payMismatch, invMismatch)

	rows, err := s.pool.Query(s.ctx, `SELECT status::text, count(*) FROM notification_logs GROUP BY 1 ORDER BY 1`)
	if err == nil {
		var parts []string
		for rows.Next() {
			var status string
			var n int
			if rows.Scan(&status, &n) == nil {
				parts = append(parts, fmt.Sprintf("%s %d", status, n))
			}
		}
		rows.Close()
		fmt.Printf("  Notifications: %s\n", strings.Join(parts, " · "))
	}
	fmt.Println()
}
