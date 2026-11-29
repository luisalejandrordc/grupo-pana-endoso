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

// systemActor is who creates the very first account: the system employee that every database starts with, the
// same one the bootstrap command records as the creator. staff.Create only asks that the actor is an admin.
var systemActor = auth.Actor{ID: auth.SystemActorID, Role: auth.RoleSystemAdmin}

// seedTeam creates every employee, the generated ones and the real ones of the staff file, through the same
// staff flow the application uses: create, receive the welcome link, activate, add a photo.
func (s *seeder) seedTeam(real []realPerson) error {
	specs := append(append([]memberSpec{}, teamSpecs...), realSpecs(real)...)
	for i, spec := range specs {
		m := &member{spec: spec, name: spec.first + " " + spec.last}
		switch {
		case spec.joinFrac > 0:
			m.joinAt = s.start.Add(days(spec.joinFrac * float64(s.opts.days)))
		case !spec.hireDate.IsZero() && spec.hireDate.After(s.start):
			m.joinAt = spec.hireDate // hired inside the history: the account is created that day
		default:
			m.joinAt = s.start.Add(days(spec.joinOffset))
		}
		if m.joinAt.After(s.limit.Add(-72 * time.Hour)) {
			m.joinAt = s.limit.Add(-72 * time.Hour)
		}
		if spec.leaveFrac > 0 {
			leave := s.start.Add(days(spec.leaveFrac * float64(s.opts.days)))
			m.leaveAt = &leave
		}
		m.joinAt = s.rng.work(m.joinAt)
		s.clk.t = m.joinAt

		creator := systemActor
		if len(s.admins) > 0 {
			creator = s.anyAdmin().actor
		}
		created, err := s.staff.Create(s.ctx, creator, s.employeeInput(i, m))
		if err != nil {
			return fmt.Errorf("employee %s: %w", m.name, err)
		}
		m.id = created.Employee.ID
		m.actor = auth.Actor{ID: m.id, Role: spec.role}
		s.clk.t = s.rng.work(m.joinAt.Add(hours(s.rng.between(2, 30))))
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
			if s.admin == nil {
				s.admin = m
			}
		case auth.RoleSalesManager:
			s.manager = m
		case auth.RoleSalesAdvisor:
			s.advisors = append(s.advisors, m)
		}
		if spec.real != nil {
			s.realEmails[strings.ToLower(spec.real.BusinessEmail)] = true
			if spec.real.PersonalEmail != "" {
				s.realEmails[strings.ToLower(spec.real.PersonalEmail)] = true
			}
		}
	}
	s.logf("%d employees created and activated (%d admins, %d advisors; %d typed by hand)", s.stats.employees, len(s.admins), len(s.advisors), len(real))
	return nil
}

// employeeInput is what the "new employee" form would send: typed data for the real people, invented data for
// the generated ones.
func (s *seeder) employeeInput(i int, m *member) staff.CreateInput {
	spec := m.spec
	if p := spec.real; p != nil {
		in := staff.CreateInput{
			DocumentType: p.DocumentType, DocumentNumber: p.DocumentNumber, FirstName: p.FirstName, LastName: p.LastName,
			NameSource: "manual", Nationality: p.Nationality, Gender: p.Gender, Birthdate: p.Birthdate,
			HireDate: p.HireDate, BusinessPhone: p.BusinessPhone, BusinessEmail: p.BusinessEmail, Role: p.Role,
		}
		if in.HireDate == "" {
			in.HireDate = date(m.joinAt)
		}
		if p.PersonalPhone != "" {
			in.PersonalPhone = &p.PersonalPhone
		}
		if p.PersonalEmail != "" {
			in.PersonalEmail = &p.PersonalEmail
		}
		return in
	}
	return staff.CreateInput{
		DocumentType: "DNI", DocumentNumber: spec.doc, FirstName: spec.first, LastName: spec.last, NameSource: "manual",
		Nationality: "Peruana", Gender: spec.gender, BusinessPhone: spec.phone(i), BusinessEmail: spec.email(),
		Birthdate: time.Date(1986+i%9, time.Month(1+i%12), 5+i%20, 0, 0, 0, 0, time.UTC).Format("2006-01-02"),
		HireDate:  date(m.joinAt), Role: string(spec.role),
	}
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
