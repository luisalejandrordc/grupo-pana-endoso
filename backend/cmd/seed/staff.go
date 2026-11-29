package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"time"
)

// realPerson is a real account typed by hand in the staff file (see assets/staff.example.json): real names,
// birthdates, emails, document numbers. The file is git-ignored, so personal data never reaches the repository.
// Such people are created through the same flow as the generated team, as system admins.
type realPerson struct {
	DocumentType   string `json:"documentType"`
	DocumentNumber string `json:"documentNumber"`
	FirstName      string `json:"firstName"`
	LastName       string `json:"lastName"`
	Nationality    string `json:"nationality"`
	Gender         string `json:"gender"`
	Birthdate      string `json:"birthdate"`
	HireDate       string `json:"hireDate"`
	BusinessPhone  string `json:"businessPhone"`
	BusinessEmail  string `json:"businessEmail"`
	PersonalPhone  string `json:"personalPhone"`
	PersonalEmail  string `json:"personalEmail"`
	Role           string `json:"role"`
}

type staffFile struct {
	Staff []realPerson `json:"staff"`
}

var datePattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// loadStaffFile reads the real people. A missing file is not an error: the seed then uses only the generated
// team. Everything that can be checked without the database is checked here, so a typo is reported at the start.
func loadStaffFile(path string) ([]realPerson, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var file staffFile
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&file); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	var problems []string
	seen := map[string]bool{}
	for i := range file.Staff {
		p := &file.Staff[i]
		who := fmt.Sprintf("staff[%d] %s %s", i, p.FirstName, p.LastName)
		if p.DocumentType == "" {
			p.DocumentType = "DNI"
		}
		if p.Nationality == "" {
			p.Nationality = "Peruana"
		}
		if p.Role == "" {
			p.Role = "system_admin"
		}
		if p.Role != "system_admin" {
			problems = append(problems, who+`: only "system_admin" is supported for real people`)
		}
		for field, value := range map[string]string{
			"documentNumber": p.DocumentNumber, "firstName": p.FirstName, "lastName": p.LastName,
			"gender": p.Gender, "birthdate": p.Birthdate, "businessPhone": p.BusinessPhone, "businessEmail": p.BusinessEmail,
		} {
			if strings.TrimSpace(value) == "" {
				problems = append(problems, who+": "+field+" is required")
			}
		}
		if !datePattern.MatchString(p.Birthdate) {
			problems = append(problems, who+": birthdate must look like 2004-10-05")
		}
		if p.HireDate != "" && !datePattern.MatchString(p.HireDate) {
			problems = append(problems, who+": hireDate must look like 2026-01-01")
		}
		for _, key := range []string{"doc|" + p.DocumentNumber, "mail|" + strings.ToLower(p.BusinessEmail)} {
			if seen[key] {
				problems = append(problems, who+": repeated "+strings.Split(key, "|")[1])
			}
			seen[key] = true
		}
	}
	if len(problems) > 0 {
		return nil, fmt.Errorf("%s has problems:\n  - %s", path, strings.Join(problems, "\n  - "))
	}
	return file.Staff, nil
}

// specs turns the real people into team members. They are system admins whose account was created early in the
// history (or on their hire date, when that falls inside it).
func realSpecs(people []realPerson) []memberSpec {
	specs := make([]memberSpec, 0, len(people))
	for i := range people {
		p := people[i]
		spec := memberSpec{
			role: "system_admin", first: p.FirstName, last: p.LastName, gender: p.Gender, doc: p.DocumentNumber,
			joinOffset: -7 + float64(i)*-0.5, photo: true, real: &p,
		}
		if t, err := time.Parse("2006-01-02", p.HireDate); err == nil {
			spec.hireDate = t
		}
		specs = append(specs, spec)
	}
	return specs
}
