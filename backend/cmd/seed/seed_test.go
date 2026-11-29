package main

import (
	"archive/zip"
	"bytes"
	"endosoflow/internal/platform/config"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSimplePDFIsWellFormed(t *testing.T) {
	data := simplePDF("Voucher de pago", []string{"Banco: BCP", "Monto: USD 1,000.00", "Operación: ñandú"})
	if !bytes.HasPrefix(data, []byte("%PDF-")) || !bytes.HasSuffix(bytes.TrimSpace(data), []byte("%%EOF")) {
		t.Fatalf("not a PDF envelope: %q ... %q", data[:8], data[len(data)-8:])
	}
	if !bytes.Contains(data, []byte("Voucher de pago")) {
		t.Error("the title is missing")
	}
}

func TestSimpleXLSXHasTheRequiredParts(t *testing.T) {
	data := simpleXLSX("Cotización", [][]any{{"Concepto", "Monto"}, {"Vehículo", "30000.00"}})
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]bool{}
	for _, f := range zr.File {
		found[f.Name] = true
	}
	for _, want := range []string{"[Content_Types].xml", "xl/workbook.xml"} {
		if !found[want] {
			t.Errorf("the workbook has no %s (the application would refuse it)", want)
		}
	}
}

func TestDrawnPicturesDecode(t *testing.T) {
	for name, data := range map[string][]byte{"car": carPNG(hexColor("#b5121b")), "avatar": avatarPNG(hexColor("#3f6fd1"))} {
		if _, err := png.Decode(bytes.NewReader(data)); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if hexColor("nonsense") != (color.RGBA{120, 120, 120, 255}) {
		t.Error("a bad color must fall back to grey")
	}
}

func TestWorkMovesToWorkingHoursAndNeverBackwards(t *testing.T) {
	r := newRnd(1)
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := 0; i < 5000; i++ {
		in := t0.Add(time.Duration(r.IntN(365*24*60)) * time.Minute)
		out := r.work(in)
		if out.Before(in) {
			t.Fatalf("%s moved back to %s", in, out)
		}
		if out.Sub(in) > 3*24*time.Hour {
			t.Fatalf("%s moved too far: %s", in, out)
		}
		l := out.In(lima)
		closing := 19
		switch l.Weekday() {
		case time.Sunday:
			t.Fatalf("%s is a Sunday", l)
		case time.Saturday:
			closing = 13
		}
		if l.Hour() < 8 || l.Hour() >= closing {
			t.Fatalf("%s is outside working hours", l)
		}
		if r.work(out) != out {
			t.Fatalf("working time %s moved again", out)
		}
	}
}

func TestDefaultCatalogIsValid(t *testing.T) {
	spec, err := parseCatalog(defaultCatalog)
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Models) < 5 {
		t.Errorf("only %d models", len(spec.Models))
	}
}

func TestParseCatalogReportsEveryProblem(t *testing.T) {
	_, err := parseCatalog([]byte(`{"models":[
		{"name":"A","slug":"Bad Slug","categories":["spaceship"],"versions":[{"name":"v","price":"abc"}],"colors":[{"name":"c","slug":"c"},{"name":"d","slug":"c"}]},
		{"name":"B","slug":"b","categories":["sedan"],"versions":[],"colors":[]}]}`))
	if err == nil {
		t.Fatal("expected problems")
	}
	for _, want := range []string{"slug must be lowercase", "unknown category spaceship", "numeric price", "duplicate color slug", "at least one version and one color"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("missing %q in:\n%v", want, err)
		}
	}
	if _, err := parseCatalog([]byte(`{"modelz":[]}`)); err == nil {
		t.Error("an unknown field must be an error (a typo would silently drop data)")
	}
}

func writeImage(t *testing.T, path string, asJPEG bool) []byte {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	var buf bytes.Buffer
	if asJPEG {
		_ = jpeg.Encode(&buf, img, nil)
	} else {
		_ = png.Encode(&buf, img)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestLoadCatalogReadsRealPictures(t *testing.T) {
	dir := t.TempDir()
	main := writeImage(t, filepath.Join(dir, "hilux", "blanco", "main_view.jpg"), true)
	front := writeImage(t, filepath.Join(dir, "hilux", "blanco", "Exterior-Front.png"), false) // case and dash are tolerated
	writeImage(t, filepath.Join(dir, "hilux", "blanco", "ignored-name.png"), false)

	lc, err := loadCatalog(dir, false)
	if err != nil {
		t.Fatal(err)
	}
	var key [2]int
	for mi, m := range lc.spec.Models {
		if m.Slug == "hilux" {
			for ci, c := range m.Colors {
				if c.Slug == "blanco" {
					key = [2]int{mi, ci}
				}
			}
		}
	}
	files := lc.images[key]
	if !bytes.Equal(files["main_view"], main) || !bytes.Equal(files["exterior_front"], front) {
		t.Error("the real pictures were not loaded unchanged")
	}
	if len(lc.warnings) != 1 || !strings.Contains(lc.warnings[0], "ignored-name.png") {
		t.Errorf("an unknown file name should be reported, got %v", lc.warnings)
	}
	if len(lc.drawn) != countSpecColors(lc.spec)-1 {
		t.Errorf("every other color should get a drawing, got %d of %d", len(lc.drawn), countSpecColors(lc.spec))
	}
	if _, err := loadCatalog(dir, true); err == nil || !strings.Contains(err.Error(), "no main_view picture") {
		t.Errorf("-require-photos must fail while colors lack a picture, got %v", err)
	}
}

func TestLoadCatalogRejectsBadFiles(t *testing.T) {
	dir := t.TempDir()
	bad := filepath.Join(dir, "yaris", "blanco")
	if err := os.MkdirAll(bad, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bad, "main_view.jpg"), []byte("not a picture"), 0o644); err != nil {
		t.Fatal(err)
	}
	writeImage(t, filepath.Join(dir, "yaris", "rojo-mica-metalico", "exterior_front.png"), false) // pictures but no main_view
	_, err := loadCatalog(dir, false)
	if err == nil {
		t.Fatal("expected an error")
	}
	for _, want := range []string{"not a JPEG, PNG or WebP", "has pictures but no main_view"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("missing %q in:\n%v", want, err)
		}
	}
}

func TestFinanceAlwaysAddsUp(t *testing.T) {
	s := &seeder{rng: newRnd(3)}
	for i := 0; i < 2000; i++ {
		f := s.newFinance(dollars(s.rng.between(17000, 90000)), &plan{})
		if f.toyota0+f.commission0+f.accessory+f.release != f.quoted {
			t.Fatalf("the quote does not add up: %+v", f)
		}
		if f.toyota1+f.commission1+f.accessory+f.release != f.quoted {
			t.Fatalf("the final amounts do not add up to the quote: %+v", f)
		}
		if f.commission1 < dollars(300) {
			t.Fatalf("the final commission is too small for the application to accept: %+v", f)
		}
	}
}

func TestStoresFollowTheConfiguration(t *testing.T) {
	r2 := config.Config{Env: "local", R2AccountID: "acct", R2CatalogBucket: "cat", R2DocumentsBucket: "docs", R2AvatarsBucket: "avatars"}
	st, err := newStores(r2)
	if err != nil || !strings.Contains(st.describe, "Cloudflare R2") || !strings.Contains(st.describe, `"docs"`) {
		t.Errorf("R2 must win when configured, even locally: %v %q", err, st.describe)
	}
	st, err = newStores(config.Config{Env: "local", LocalMediaDir: "/tmp/x"})
	if err != nil || !strings.Contains(st.describe, "local folder") {
		t.Errorf("local without R2 uses the disk: %v %q", err, st.describe)
	}
	if _, err = newStores(config.Config{Env: "staging"}); err == nil {
		t.Error("staging without R2 must not fall back to the local disk")
	}
}

func TestUniqueValuesAreNeverRepeated(t *testing.T) {
	s := &seeder{rng: newRnd(5), unique: map[string]bool{}, seq: map[string]int{}}
	seen := map[string]bool{}
	for i := 0; i < 500; i++ {
		v := s.fresh("plate", func() string { return s.rng.digits(2) })
		if seen[v] {
			t.Fatalf("%s repeated", v)
		}
		seen[v] = true
		if i == 99 {
			break // only 100 two-digit values exist
		}
	}
}

func writeStaff(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "staff.local.json")
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestStaffFileMissingMeansNobodyExtra(t *testing.T) {
	people, err := loadStaffFile(filepath.Join(t.TempDir(), "nope.json"))
	if err != nil || people != nil {
		t.Fatalf("a missing file is fine: %v %v", people, err)
	}
}

func TestStaffFileDefaultsAndSpecs(t *testing.T) {
	path := writeStaff(t, `{"staff":[{"documentNumber":"70000001","firstName":"Ana","lastName":"Prueba Uno","gender":"F",
		"birthdate":"2003-02-14","businessPhone":"999333444","businessEmail":"Ana@Example.com","hireDate":"2026-09-01"}]}`)
	people, err := loadStaffFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if p := people[0]; p.DocumentType != "DNI" || p.Nationality != "Peruana" || p.Role != "system_admin" {
		t.Errorf("defaults were not applied: %+v", p)
	}
	spec := realSpecs(people)[0]
	if spec.real == nil || spec.email() != "Ana@Example.com" || spec.documentType() != "DNI" || spec.hireDate.IsZero() || !spec.photo {
		t.Errorf("the real person must keep the typed data and get a photo: %+v", spec)
	}
}

func TestStaffFileReportsEveryProblem(t *testing.T) {
	path := writeStaff(t, `{"staff":[
		{"documentNumber":"70000001","firstName":"Ana","lastName":"A","gender":"F","birthdate":"14/02/2003","businessPhone":"1","businessEmail":"a@x.com","role":"sales_advisor"},
		{"documentNumber":"70000001","firstName":"Beto","lastName":"B","gender":"M","birthdate":"2003-02-14","businessPhone":"1","businessEmail":"A@x.com","hireDate":"soon"},
		{"documentNumber":"70000003","firstName":"","lastName":"C"}]}`)
	_, err := loadStaffFile(path)
	if err == nil {
		t.Fatal("expected problems")
	}
	for _, want := range []string{"only \"system_admin\"", "birthdate must look like", "hireDate must look like", "repeated 70000001", "repeated a@x.com", "firstName is required", "businessEmail is required"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("missing %q in:\n%v", want, err)
		}
	}
	if _, err := loadStaffFile(writeStaff(t, `{"staf":[]}`)); err == nil {
		t.Error("a misspelled field must be an error, not silently ignored")
	}
}

func TestTheExampleFileIsValidJSONForTheLoader(t *testing.T) {
	people, err := loadStaffFile("assets/staff.example.json")
	if err != nil || len(people) != 1 {
		t.Fatalf("the template must stay loadable: %v %v", people, err)
	}
}

func TestGeneratedTeamHasNoDuplicates(t *testing.T) {
	docs, mails := map[string]bool{}, map[string]bool{}
	for _, spec := range teamSpecs {
		if docs[spec.doc] || mails[spec.email()] {
			t.Errorf("duplicate team member %s %s", spec.first, spec.last)
		}
		docs[spec.doc], mails[spec.email()] = true, true
	}
}

func TestFormatDuration(t *testing.T) {
	for in, want := range map[time.Duration]string{
		850 * time.Millisecond:                                "850ms",
		4210 * time.Millisecond:                               "4.2s",
		51400 * time.Millisecond:                              "51s",
		3*time.Minute + 12*time.Second + 400*time.Millisecond: "3m12s",
		time.Hour + 5*time.Second:                             "60m05s",
	} {
		if got := formatDuration(in); got != want {
			t.Errorf("%v: got %q, want %q", in, got, want)
		}
	}
}
