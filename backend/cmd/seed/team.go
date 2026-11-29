package main

import (
	"endosoflow/internal/auth"
	"endosoflow/internal/platform/database"
	"endosoflow/internal/staff"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// tokenFrom pulls the single-use token out of an account link.
func tokenFrom(link string) (string, error) {
	u, err := url.Parse(link)
	if err != nil {
		return "", err
	}
	token := u.Query().Get("token")
	if token == "" {
		return "", fmt.Errorf("no token in link %q", link)
	}
	return token, nil
}

func (s *seeder) client(device string) auth.ClientInfo {
	return auth.ClientInfo{DeviceInfo: device, IP: "198.51.100." + fmt.Sprint(1+s.rng.IntN(250))}
}

// activateEmployee does what the person does with the welcome email: opens the link and sets a password.
func (s *seeder) activateEmployee(id uuid.UUID) error {
	link, err := s.auth.MintActivationLink(s.ctx, id)
	if err != nil {
		return err
	}
	token, err := tokenFrom(link)
	if err != nil {
		return err
	}
	_, err = s.auth.Activate(s.ctx, token, s.opts.password, s.client(pick(s.rng, devices)))
	return err
}

// activateCustomer does the same for a customer, in the customer portal.
func (s *seeder) activateCustomer(id uuid.UUID) error {
	var link auth.AccountLink
	err := database.WithTx(s.ctx, s.pool, func(tx pgx.Tx) error {
		issued, skipped, err := s.auth.IssueLink(s.ctx, tx, auth.LinkActivation, auth.LinkRecipient{CustomerID: &id})
		if err != nil {
			return err
		}
		if skipped != "" {
			return errors.New(skipped)
		}
		link = issued
		return nil
	})
	if err != nil {
		return err
	}
	token, err := tokenFrom(link.URL)
	if err != nil {
		return err
	}
	_, err = s.auth.Activate(s.ctx, token, s.opts.password, s.client(pick(s.rng, devices)))
	return err
}

func (s *seeder) seedTeam() error {
	var existingAdmin uuid.UUID
	err := s.pool.QueryRow(s.ctx, `SELECT id FROM employees
		WHERE role = 'system_admin' AND is_active AND NOT is_system ORDER BY created_at LIMIT 1`).Scan(&existingAdmin)
	haveAdmin := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}

	for i, spec := range teamSpecs {
		m := &member{spec: spec, name: spec.first + " " + spec.last, known: true}
		switch {
		case spec.joinFrac > 0:
			m.joinAt = s.start.Add(days(spec.joinFrac * float64(s.opts.days)))
		default:
			m.joinAt = s.start.Add(days(spec.joinOffset))
		}
		if spec.leaveFrac > 0 {
			leave := s.start.Add(days(spec.leaveFrac * float64(s.opts.days)))
			m.leaveAt = &leave
		}
		m.joinAt = s.rng.work(m.joinAt)
		s.clk.t = m.joinAt

		if spec.role == auth.RoleSystemAdmin && s.admin == nil {
			if haveAdmin {
				// The database already has its own admin: use it as the actor, keep its password out of the story.
				m.id, m.known, m.name = existingAdmin, false, "administrador existente"
				m.actor = auth.Actor{ID: existingAdmin, Role: auth.RoleSystemAdmin}
				m.activeFrom = m.joinAt
				s.admin = m
				s.admins = append(s.admins, m)
				s.logf("using the existing system admin as the acting administrator")
				continue
			}
			link, err := auth.BootstrapAdmin(s.ctx, s.auth, auth.BootstrapAdminInput{
				DocumentType: "DNI", DocumentNumber: spec.doc, FirstName: spec.first, LastName: spec.last,
				Nationality: "Peruana", Gender: spec.gender, BusinessPhone: spec.phone(i), BusinessEmail: spec.email(),
				Birthdate: time.Date(1984, 3, 12, 0, 0, 0, 0, time.UTC), HireDate: m.joinAt.In(lima).Truncate(24 * time.Hour),
			})
			if err != nil {
				return err
			}
			if err := s.pool.QueryRow(s.ctx, `SELECT id FROM employees WHERE document_number = $1`, spec.doc).Scan(&m.id); err != nil {
				return err
			}
			token, err := tokenFrom(link)
			if err != nil {
				return err
			}
			s.clk.t = m.joinAt.Add(hours(s.rng.between(1, 6)))
			if _, err := s.auth.Activate(s.ctx, token, s.opts.password, s.client(pick(s.rng, devices))); err != nil {
				return err
			}
			m.actor = auth.Actor{ID: m.id, Role: auth.RoleSystemAdmin}
			m.activeFrom = s.clk.t
			s.admin = m
			s.admins = append(s.admins, m)
			s.team = append(s.team, m)
			s.stats.employees++
			continue
		}

		in := staff.CreateInput{
			DocumentType: "DNI", DocumentNumber: spec.doc, FirstName: spec.first, LastName: spec.last, NameSource: "manual",
			Nationality: "Peruana", Gender: spec.gender, BusinessPhone: spec.phone(i), BusinessEmail: spec.email(),
			Birthdate: time.Date(1986+i%9, time.Month(1+i%12), 5+i, 0, 0, 0, 0, time.UTC).Format("2006-01-02"),
			HireDate:  date(m.joinAt), Role: string(spec.role),
		}
		created, err := s.staff.Create(s.ctx, s.anyAdmin().actor, in)
		if err != nil {
			return fmt.Errorf("employee %s: %w", m.name, err)
		}
		m.id = created.Employee.ID
		m.actor = auth.Actor{ID: m.id, Role: spec.role}
		s.clk.t = m.joinAt.Add(hours(s.rng.between(2, 30)))
		s.clk.t = s.rng.work(s.clk.t)
		if err := s.activateEmployee(m.id); err != nil {
			return fmt.Errorf("activate %s: %w", m.name, err)
		}
		m.activeFrom = s.clk.t
		if spec.photo {
			if err := s.setPhoto(m); err != nil {
				return fmt.Errorf("photo of %s: %w", m.name, err)
			}
		}
		s.team = append(s.team, m)
		s.stats.employees++
		switch spec.role {
		case auth.RoleSystemAdmin:
			s.admins = append(s.admins, m)
		case auth.RoleSalesManager:
			s.manager = m
		case auth.RoleSalesAdvisor:
			s.advisors = append(s.advisors, m)
		}
	}
	if s.admin != nil && haveAdmin {
		s.team = append(s.team, s.admin)
	}
	s.logf("%d employees created and activated (%d admins, %d advisors)", s.stats.employees, len(s.admins), len(s.advisors))
	return nil
}

// setPhoto uploads a real photo when the avatars folder has one for this employee, and a drawn one otherwise.
func (s *seeder) setPhoto(m *member) error {
	var data []byte
	for _, ext := range []string{".jpg", ".jpeg", ".png", ".webp"} {
		if b, err := os.ReadFile(filepath.Join(s.opts.avatarsDir, m.spec.doc+ext)); err == nil {
			data = b
			break
		}
	}
	if data == nil {
		palette := []string{"#3f6fd1", "#2f9e7f", "#b5587a", "#c9822b", "#7a5fc4"}
		data = avatarPNG(hexColor(palette[int(m.spec.doc[len(m.spec.doc)-1]-'0')%len(palette)]))
	}
	s.clk.t = s.rng.work(m.activeFrom.Add(hours(s.rng.between(1, 48))))
	_, err := s.staff.SetPhoto(s.ctx, m.actor, data)
	return err
}

// seedDepartures turns off the accounts of people who have left. The stories already handed their sales over,
// and the application itself refuses to deactivate an advisor who still has active ones.
func (s *seeder) seedDepartures() error {
	for _, m := range s.team {
		if m.leaveAt == nil {
			continue
		}
		s.clk.t = s.rng.work(m.leaveAt.Add(hours(s.rng.between(1, 5))))
		if _, err := s.staff.Deactivate(s.ctx, s.anyAdmin().actor, m.id); err != nil {
			return fmt.Errorf("deactivate %s: %w", m.name, err)
		}
		// A former employee tries their old account a couple of times (and is refused).
		for _, after := range []float64{2, 9} {
			t := s.rng.work(m.leaveAt.Add(days(after)))
			if t.After(s.limit) {
				continue
			}
			s.clk.t = t
			_, _ = s.auth.Login(s.ctx, auth.LoginRequest{DocumentType: "DNI", DocumentNumber: m.spec.doc, Password: s.opts.password},
				s.client(pick(s.rng, devices)))
			s.stats.failedLogins++
		}
		s.logf("%s left the company on %s", m.name, date(*m.leaveAt))
	}
	return nil
}

func initials(name string) string {
	var b strings.Builder
	for _, f := range strings.Fields(name) {
		b.WriteString(strings.ToUpper(f[:1]))
	}
	return b.String()
}
