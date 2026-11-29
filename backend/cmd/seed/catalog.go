package main

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"endosoflow/internal/catalog"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/google/uuid"
)

// defaultCatalog is the catalog used when the vehicles folder has no catalog.json of its own.
//
//go:embed assets/vehicles/catalog.json
var defaultCatalog []byte

// The viewpoints a color can have pictures for. Only main_view is required by the application.
var viewpoints = []string{"main_view", "exterior_front", "exterior_left", "exterior_right", "exterior_rear", "interior"}

var validCategories = map[string]bool{"camioneta": true, "comercial": true, "familiar": true, "hatchback": true, "sedan": true}

var slugPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

type catalogSpec struct {
	Models []modelSpec `json:"models"`
}

type modelSpec struct {
	Name        string        `json:"name"`
	Slug        string        `json:"slug"`
	Description string        `json:"description"`
	Categories  []string      `json:"categories"`
	Versions    []versionSpec `json:"versions"`
	Colors      []colorSpec   `json:"colors"`
}

type versionSpec struct {
	Name  string `json:"name"`
	Price string `json:"price"`
}

type colorSpec struct {
	Name string `json:"name"`
	Slug string `json:"slug"`
	// Hex is only used to draw a placeholder when there is no real photo of this color.
	Hex string `json:"hex"`
}

// loadedCatalog is the catalog with the pictures found for each of its colors.
type loadedCatalog struct {
	spec     catalogSpec
	dir      string
	images   map[[2]int]map[string][]byte // model, color -> viewpoint -> file
	drawn    []string                     // colors that will get a drawn placeholder instead of a photo
	warnings []string
}

func parseCatalog(raw []byte) (catalogSpec, error) {
	var spec catalogSpec
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&spec); err != nil {
		return spec, fmt.Errorf("catalog.json: %w", err)
	}
	var problems []string
	models := map[string]bool{}
	if len(spec.Models) == 0 {
		problems = append(problems, "the catalog has no models")
	}
	for _, m := range spec.Models {
		where := "model " + strconv.Quote(m.Name)
		switch {
		case strings.TrimSpace(m.Name) == "":
			problems = append(problems, "a model has no name")
		case !slugPattern.MatchString(m.Slug):
			problems = append(problems, where+": slug must be lowercase letters, digits and dashes")
		case models[m.Slug]:
			problems = append(problems, where+": duplicate slug "+m.Slug)
		}
		models[m.Slug] = true
		if len(m.Categories) == 0 {
			problems = append(problems, where+": needs at least one category")
		}
		for _, c := range m.Categories {
			if !validCategories[c] {
				problems = append(problems, where+": unknown category "+c)
			}
		}
		if len(m.Versions) == 0 || len(m.Colors) == 0 {
			problems = append(problems, where+": needs at least one version and one color")
		}
		for _, v := range m.Versions {
			if _, err := strconv.ParseFloat(v.Price, 64); err != nil || strings.TrimSpace(v.Name) == "" {
				problems = append(problems, where+": version "+strconv.Quote(v.Name)+" needs a name and a numeric price")
			}
		}
		colors := map[string]bool{}
		for _, c := range m.Colors {
			switch {
			case strings.TrimSpace(c.Name) == "":
				problems = append(problems, where+": a color has no name")
			case !slugPattern.MatchString(c.Slug):
				problems = append(problems, where+": color "+strconv.Quote(c.Name)+": slug must be lowercase letters, digits and dashes")
			case colors[c.Slug]:
				problems = append(problems, where+": duplicate color slug "+c.Slug)
			}
			colors[c.Slug] = true
		}
	}
	if len(problems) > 0 {
		return spec, errors.New("catalog.json has problems:\n  - " + strings.Join(problems, "\n  - "))
	}
	return spec, nil
}

var imageExtensions = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true}

// loadCatalog reads catalog.json (the vehicles folder's own, or the built-in one) and every picture it finds
// under <dir>/<model slug>/<color slug>/<viewpoint>.(jpg|png|webp). Every file is checked the way the
// application checks uploads, so a bad picture is reported now and not half way through the seed.
func loadCatalog(dir string, requirePhotos bool) (*loadedCatalog, error) {
	raw := defaultCatalog
	if b, err := os.ReadFile(filepath.Join(dir, "catalog.json")); err == nil {
		raw = b
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	spec, err := parseCatalog(raw)
	if err != nil {
		return nil, err
	}
	lc := &loadedCatalog{spec: spec, dir: dir, images: map[[2]int]map[string][]byte{}}
	var problems []string
	for mi, m := range spec.Models {
		for ci, c := range m.Colors {
			files := map[string][]byte{}
			folder := filepath.Join(dir, m.Slug, c.Slug)
			entries, err := os.ReadDir(folder)
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				return nil, err
			}
			for _, e := range entries {
				ext := strings.ToLower(filepath.Ext(e.Name()))
				if e.IsDir() || !imageExtensions[ext] {
					continue
				}
				path := filepath.Join(folder, e.Name())
				viewpoint := strings.ReplaceAll(strings.ToLower(strings.TrimSuffix(e.Name(), filepath.Ext(e.Name()))), "-", "_")
				if !contains(viewpoints, viewpoint) {
					lc.warnings = append(lc.warnings, fmt.Sprintf("%s: %q is not a viewpoint name (use %s); ignored", path, e.Name(), strings.Join(viewpoints, ", ")))
					continue
				}
				if _, dup := files[viewpoint]; dup {
					problems = append(problems, fmt.Sprintf("%s: more than one file for %s", folder, viewpoint))
					continue
				}
				data, err := os.ReadFile(path)
				if err != nil {
					return nil, err
				}
				switch kind := http.DetectContentType(data); {
				case len(data) > catalog.MaxImageBytes:
					problems = append(problems, fmt.Sprintf("%s: larger than %d MB", path, catalog.MaxImageBytes>>20))
				case kind != "image/jpeg" && kind != "image/png" && kind != "image/webp":
					problems = append(problems, fmt.Sprintf("%s: not a JPEG, PNG or WebP picture (it looks like %s)", path, kind))
				default:
					files[viewpoint] = data
				}
			}
			if files["main_view"] == nil {
				if len(files) > 0 {
					problems = append(problems, fmt.Sprintf("%s: has pictures but no main_view", folder))
				}
				label := m.Name + " – " + c.Name
				if requirePhotos {
					problems = append(problems, fmt.Sprintf("%s: no main_view picture in %s", label, folder))
				}
				lc.drawn = append(lc.drawn, label)
				files = map[string][]byte{"main_view": carPNG(hexColor(c.Hex))}
			}
			lc.images[[2]int{mi, ci}] = files
		}
	}
	if len(problems) > 0 {
		return nil, errors.New("the vehicle pictures have problems:\n  - " + strings.Join(problems, "\n  - "))
	}
	return lc, nil
}

func contains(list []string, s string) bool {
	for _, item := range list {
		if item == s {
			return true
		}
	}
	return false
}

// printImagePlan lists where each picture goes and which ones already exist, so the folder can be filled in.
func printImagePlan(dir string, requirePhotos bool) error {
	lc, err := loadCatalog(dir, false)
	if err != nil {
		return err
	}
	fmt.Printf("Vehicle pictures are read from %s\n", dir)
	fmt.Println("Put each picture at <model>/<color>/<viewpoint>.jpg (or .png / .webp). Only main_view is required.")
	fmt.Printf("Viewpoints: %s\n\n", strings.Join(viewpoints, ", "))
	missing := 0
	for mi, m := range lc.spec.Models {
		fmt.Printf("%s\n", m.Name)
		for ci, c := range m.Colors {
			files := lc.images[[2]int{mi, ci}]
			var have []string
			for _, v := range viewpoints {
				if _, ok := files[v]; ok && !isDrawn(lc, m, c) {
					have = append(have, v)
				}
			}
			state := "no pictures yet (a drawing will be used)"
			if len(have) > 0 {
				state = "has: " + strings.Join(have, ", ")
			} else {
				missing++
			}
			fmt.Printf("  %-28s %s/%s/   %s\n", c.Name, m.Slug, c.Slug, state)
		}
	}
	fmt.Printf("\n%d colors still without a real main_view picture.\n", missing)
	for _, w := range lc.warnings {
		fmt.Println("warning:", w)
	}
	if requirePhotos && missing > 0 {
		return fmt.Errorf("%d colors have no main_view picture", missing)
	}
	return nil
}

func isDrawn(lc *loadedCatalog, m modelSpec, c colorSpec) bool {
	return contains(lc.drawn, m.Name+" – "+c.Name)
}

// car is one model of the catalog as it exists in the database, with what a sale needs to pick from it.
type car struct {
	name     string
	versions []carVersion
	colors   []carColor
	weight   float64
}

type carVersion struct {
	id    uuid.UUID
	name  string
	price cents
}

type carColor struct {
	id   uuid.UUID
	name string
}

// popularity makes some models sell much more than others, like a real dealer's mix.
var popularity = map[string]float64{
	"hilux":         5,
	"corolla-cross": 4,
	"yaris":         3.5,
	"corolla":       3.5,
	"raize":         3,
	"fortuner":      2.5,
	"agya":          2.5,
	"rav4":          2,
	"hiace":         1.5,
}

// seedCatalog creates every model with its versions, colors and pictures through the catalog service, so the
// pictures go to the public bucket (R2 when it is configured) and the audit trail is the real one.
func (s *seeder) seedCatalog(lc *loadedCatalog) error {
	s.clk.t = s.rng.work(s.start.Add(-days(5)))
	uploaded := 0
	for mi, m := range lc.spec.Models {
		s.clk.t = s.clk.t.Add(hours(s.rng.between(0.1, 0.6)))
		firstColor := lc.images[[2]int{mi, 0}]
		first := m.Versions[0]
		model, err := s.catalog.CreateModel(s.ctx, s.admin.actor, catalog.CreateModelInput{
			Name: m.Name, Description: m.Description, Categories: m.Categories,
			Version: catalog.VersionInput{Name: first.Name, ReferencePrice: catalog.Money{Raw: first.Price, Set: true}},
			Color:   catalog.ColorInput{Name: m.Colors[0].Name},
		}, firstColor["main_view"])
		if err != nil {
			return fmt.Errorf("model %s: %w", m.Name, err)
		}
		uploaded++
		c := car{name: m.Name, weight: popularity[m.Slug]}
		if c.weight == 0 {
			c.weight = 1
		}
		c.versions = append(c.versions, carVersion{model.Versions[0].ID, first.Name, priceCents(first.Price)})
		c.colors = append(c.colors, carColor{model.Colors[0].ID, m.Colors[0].Name})
		for _, v := range m.Versions[1:] {
			created, err := s.catalog.CreateVersion(s.ctx, s.admin.actor, model.ID, catalog.VersionInput{
				Name: v.Name, ReferencePrice: catalog.Money{Raw: v.Price, Set: true},
			})
			if err != nil {
				return fmt.Errorf("version %s %s: %w", m.Name, v.Name, err)
			}
			c.versions = append(c.versions, carVersion{created.ID, v.Name, priceCents(v.Price)})
		}
		for ci, col := range m.Colors[1:] {
			ci++
			created, err := s.catalog.CreateColor(s.ctx, s.admin.actor, model.ID, catalog.ColorInput{Name: col.Name}, lc.images[[2]int{mi, ci}]["main_view"])
			if err != nil {
				return fmt.Errorf("color %s %s: %w", m.Name, col.Name, err)
			}
			uploaded++
			c.colors = append(c.colors, carColor{created.ID, col.Name})
		}
		// The other viewpoints, when there are real pictures for them.
		for ci, col := range c.colors {
			files := lc.images[[2]int{mi, ci}]
			extra := make([]string, 0, len(files))
			for v := range files {
				if v != "main_view" {
					extra = append(extra, v)
				}
			}
			sort.Strings(extra)
			for _, v := range extra {
				if _, err := s.catalog.PutImage(s.ctx, s.admin.actor, col.id, v, files[v]); err != nil {
					return fmt.Errorf("picture %s %s %s: %w", m.Name, col.name, v, err)
				}
				uploaded++
			}
		}
		s.cars = append(s.cars, c)
	}
	s.logf("%d models, %d versions, %d colors, %d pictures", len(s.cars), countVersions(s.cars), countColors(s.cars), uploaded)
	return nil
}

func priceCents(price string) cents {
	f, _ := strconv.ParseFloat(price, 64)
	return dollars(f)
}

func countVersions(cars []car) (n int) {
	for _, c := range cars {
		n += len(c.versions)
	}
	return
}

func countColors(cars []car) (n int) {
	for _, c := range cars {
		n += len(c.colors)
	}
	return
}
