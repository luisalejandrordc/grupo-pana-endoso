package main

import (
	"endosoflow/internal/auth"
	"endosoflow/internal/platform/database"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
)

// seedTraffic gives the System tab of the dashboard something to say about security: people signing in day
// after day, the odd typo, an account locked after five wrong passwords, password resets, strangers trying
// document numbers, and a former employee trying to come back. Everything goes through the real login flow with
// the simulated clock, so it lands in access_logs exactly as it would have.
func (s *seeder) seedTraffic() error {
	people := s.team
	history := int(s.now.Sub(s.start).Hours()/24) + 1

	type incident struct {
		day int
		who *member
	}
	var lockouts, resets []incident
	var workers []*member
	for _, m := range people {
		if m.spec.role == auth.RoleSalesAdvisor && m.leaveAt == nil {
			workers = append(workers, m)
		}
	}
	for i := 0; i < 3 && len(workers) > 0; i++ {
		lockouts = append(lockouts, incident{day: history/4 + s.rng.IntN(history*3/4-2), who: pick(s.rng, workers)})
	}
	for i := 0; i < 4 && len(people) > 0; i++ {
		resets = append(resets, incident{day: history/5 + s.rng.IntN(history*4/5-2), who: pick(s.rng, people)})
	}

	base := time.Date(s.start.In(lima).Year(), s.start.In(lima).Month(), s.start.In(lima).Day(), 0, 0, 0, 0, lima)
	for d := 0; d <= history; d++ {
		dayStart := base.AddDate(0, 0, d)
		weekday := dayStart.Weekday()
		if weekday == time.Sunday {
			continue
		}
		span := 10.0
		if weekday == time.Saturday {
			span = 4.5
		}
		at := func() time.Time { return dayStart.Add(hours(8 + s.rng.between(0, span))).UTC() }

		for _, m := range people {
			if !s.canSignIn(m, dayStart) {
				continue
			}
			chance := map[auth.Role]float64{auth.RoleSalesAdvisor: 0.85, auth.RoleSalesManager: 0.92, auth.RoleSystemAdmin: 0.5}[m.spec.role]
			if weekday == time.Saturday {
				chance *= 0.45
			}
			if !s.rng.chance(chance) {
				continue
			}
			n := 1
			if s.rng.chance(0.25) {
				n = 2
			}
			times := make([]time.Time, n)
			for i := range times {
				times[i] = at()
			}
			sort.Slice(times, func(a, b int) bool { return times[a].Before(times[b]) })
			for _, t := range times {
				if err := s.employeeSession(m, t, s.rng.chance(0.03)); err != nil {
					return err
				}
			}
		}

		for _, in := range lockouts {
			if in.day == d && s.canSignIn(in.who, dayStart) {
				if err := s.lockout(in.who, at()); err != nil {
					return err
				}
			}
		}
		for _, in := range resets {
			if in.day == d && s.canSignIn(in.who, dayStart) {
				if err := s.passwordReset(in.who, at()); err != nil {
					return err
				}
			}
		}
		// Strangers (or typos of a document number) now and then.
		if s.rng.chance(0.12) {
			if err := s.strangerAttempt(at()); err != nil {
				return err
			}
		}
	}
	s.logf("%d employee sign-ins, %d failed attempts, %d lockouts, %d password resets", s.stats.logins, s.stats.failedLogins, s.stats.lockouts, s.stats.resets)
	return s.customerTraffic()
}

func (s *seeder) canSignIn(m *member, dayStart time.Time) bool {
	if dayStart.Add(20 * time.Hour).Before(m.activeFrom) {
		return false
	}
	return m.leaveAt == nil || dayStart.Before(*m.leaveAt)
}

// employeeSession is one working session: an optional typo, the sign-in, and usually a sign-out later.
func (s *seeder) employeeSession(m *member, t time.Time, typo bool) error {
	if t.After(s.limit) {
		return nil
	}
	info := s.client(pick(s.rng, devices))
	s.clk.t = t
	if typo {
		_, _ = s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: m.spec.documentType(), DocumentNumber: m.spec.doc, Password: s.opts.password + "x"}, info)
		s.stats.failedLogins++
		s.clk.t = t.Add(hours(s.rng.between(10, 40) / 3600))
	}
	session, err := s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: m.spec.documentType(), DocumentNumber: m.spec.doc, Password: s.opts.password, RememberMe: s.rng.chance(0.3)}, info)
	if err != nil {
		return err
	}
	s.stats.logins++
	if s.rng.chance(0.6) {
		s.clk.t = t.Add(hours(s.rng.between(1, 8)))
		if s.clk.t.Before(s.limit) {
			_ = s.auth.Logout(s.ctx, session.RefreshToken, info)
		}
	}
	return nil
}

// lockout is five wrong passwords in a few minutes, attempts while locked, and a success once the lock expires.
func (s *seeder) lockout(m *member, t time.Time) error {
	if t.After(s.limit.Add(-2 * time.Hour)) {
		return nil
	}
	info := s.client(pick(s.rng, devices))
	for i := 0; i < 5; i++ {
		s.clk.t = t.Add(time.Duration(i) * 40 * time.Second)
		_, _ = s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: m.spec.documentType(), DocumentNumber: m.spec.doc, Password: "Clave-equivocada-" + s.rng.digits(2)}, info)
		s.stats.failedLogins++
	}
	for _, minutes := range []float64{4, 9} {
		s.clk.t = t.Add(hours(minutes / 60))
		_, _ = s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: m.spec.documentType(), DocumentNumber: m.spec.doc, Password: s.opts.password}, info)
		s.stats.failedLogins++
	}
	s.clk.t = t.Add(hours(s.rng.between(18, 30) / 60))
	if _, err := s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: m.spec.documentType(), DocumentNumber: m.spec.doc, Password: s.opts.password}, info); err != nil {
		return err
	}
	s.stats.logins++
	s.stats.lockouts++
	return nil
}

// passwordReset is "I forgot my password": the request, the emailed link, the new password, the sign-in. The new
// password is the demo one again, so the account keeps working with it.
func (s *seeder) passwordReset(m *member, t time.Time) error {
	if t.After(s.limit.Add(-time.Hour)) {
		return nil
	}
	info := s.client(pick(s.rng, devices))
	s.clk.t = t
	if err := s.auth.ForgotPassword(s.ctx, m.spec.documentType(), m.spec.doc, info); err != nil {
		return err
	}
	s.clk.t = t.Add(2 * time.Minute)
	var link auth.AccountLink
	err := database.WithTx(s.ctx, s.pool, func(tx pgx.Tx) error {
		issued, _, err := s.auth.IssueLink(s.ctx, tx, auth.LinkPasswordReset, auth.LinkRecipient{EmployeeID: &m.id})
		link = issued
		return err
	})
	if err != nil {
		return err
	}
	token, err := tokenFrom(link.URL)
	if err != nil {
		return err
	}
	s.clk.t = t.Add(9 * time.Minute)
	if err := s.auth.ResetPassword(s.ctx, token, s.opts.password, info); err != nil {
		return err
	}
	s.clk.t = t.Add(12 * time.Minute)
	if _, err := s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: m.spec.documentType(), DocumentNumber: m.spec.doc, Password: s.opts.password}, info); err != nil {
		return err
	}
	s.stats.logins++
	s.stats.resets++
	return nil
}

func (s *seeder) strangerAttempt(t time.Time) error {
	if t.After(s.limit) {
		return nil
	}
	s.clk.t = t
	_, _ = s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: "DNI", DocumentNumber: "7" + s.rng.digits(7), Password: "Prueba-" + s.rng.digits(4)},
		s.client(pick(s.rng, devices)))
	s.stats.failedLogins++
	return nil
}

// customerTraffic has the activated customers visit the portal now and then, with an occasional typo.
func (s *seeder) customerTraffic() error {
	type visit struct {
		at time.Time
		c  *client
	}
	var visits []visit
	for _, c := range s.clients {
		if !c.active {
			continue
		}
		count := 2 + s.rng.IntN(10)
		for i := 0; i < count; i++ {
			from := c.activatedAt.Add(time.Hour)
			if !from.Before(s.limit) {
				break
			}
			t := from.Add(hours(s.rng.Float64() * s.limit.Sub(from).Hours()))
			t = s.rng.work(t)
			if t.Before(s.limit) {
				visits = append(visits, visit{t, c})
			}
		}
	}
	sort.Slice(visits, func(a, b int) bool { return visits[a].at.Before(visits[b].at) })
	for _, v := range visits {
		in := v.c.spec.in
		info := s.client(pick(s.rng, devices))
		s.clk.t = v.at
		if s.rng.chance(0.06) {
			_, _ = s.auth.CustomerLogin(s.ctx, auth.LoginRequest{DocumentType: in.DocumentType, DocumentNumber: in.DocumentNumber, Password: s.opts.password + "1"}, info)
			s.clk.t = v.at.Add(30 * time.Second)
		}
		if _, err := s.auth.CustomerLogin(s.ctx, auth.LoginRequest{DocumentType: in.DocumentType, DocumentNumber: in.DocumentNumber, Password: s.opts.password}, info); err != nil {
			return err
		}
		s.stats.customerLogins++
	}
	s.logf("%d customer portal sign-ins", s.stats.customerLogins)
	return nil
}
