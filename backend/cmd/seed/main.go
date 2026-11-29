// Command seed fills a development (or staging) database with a believable history, so every screen of the
// application has something to show, the BI dashboard above all.
//
// It does not insert rows behind the application's back: it drives the same services the API uses (staff,
// customers, catalog, sales, tasks, documents, auth), so the rules, the audit trail, the snapshots and the files
// are the real ones. What makes the history believable is a simulated clock: the services are given a clock that
// the seed moves through the story of every sale, so tasks start, wait, finish on time or late, and get reopened,
// cancelled or reassigned at moments in the past. Sales begin up to -days ago, and whatever has not finished by
// today is left in progress, late, approaching its deadline or stalled, just as it would be.
//
// Files go where the application keeps them: catalog pictures to the public bucket, sale documents to the
// private one, employee photos to the avatars one. With R2 configured they go to Cloudflare R2; without it, to
// the local media folder. Vehicle pictures are read from a folder you fill with real photos (see -list-images).
//
//	make seed                              # uses backend/.env
//	make seed ARGS="-list-images"          # shows where each vehicle picture goes
//	make seed ARGS="-sales 120 -days 300"  # a bigger history
//
// It refuses to run against production, and a second run is refused because the demo accounts already exist.
package main

import (
	"context"
	"endosoflow/internal/adapters/storage"
	"endosoflow/internal/auth"
	"endosoflow/internal/catalog"
	"endosoflow/internal/customers"
	"endosoflow/internal/documents"
	"endosoflow/internal/platform/config"
	"endosoflow/internal/platform/database"
	"endosoflow/internal/sales"
	"endosoflow/internal/staff"
	"endosoflow/internal/tasks"
	"flag"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultPassword = "Demo-12345!"

type options struct {
	sales         int
	days          int
	seed          uint64
	password      string
	vehiclesDir   string
	avatarsDir    string
	staffFile     string
	requirePhotos bool
	listImages    bool
	yes           bool
	pending       int
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
}

func run() error {
	processStart := time.Now()
	var o options
	flag.IntVar(&o.sales, "sales", 72, "how many sales to create")
	flag.IntVar(&o.days, "days", 210, "how many days of history to simulate (the dashboard keeps up to three years)")
	flag.Uint64Var(&o.seed, "seed", 7, "seed of the random values, so two runs tell the same story")
	flag.StringVar(&o.password, "password", defaultPassword, "password of every demo account")
	flag.StringVar(&o.vehiclesDir, "vehicles", envOr("SEED_VEHICLES_DIR", "./cmd/seed/assets/vehicles"), "folder with the vehicle pictures: <model>/<color>/<viewpoint>.jpg")
	flag.StringVar(&o.avatarsDir, "avatars", envOr("SEED_AVATARS_DIR", "./cmd/seed/assets/avatars"), "optional folder with employee photos named after the document number, e.g. 40123003.jpg")
	flag.StringVar(&o.staffFile, "staff-file", envOr("SEED_STAFF_FILE", "./cmd/seed/assets/staff.local.json"), "optional JSON file with real people to create as admins (see assets/staff.example.json)")
	flag.BoolVar(&o.requirePhotos, "require-photos", false, "fail when a color has no real main_view picture, instead of drawing a placeholder")
	flag.BoolVar(&o.listImages, "list-images", false, "show where each vehicle picture goes and which exist, then exit")
	flag.BoolVar(&o.yes, "yes", false, "confirm seeding a staging environment")
	flag.IntVar(&o.pending, "pending", 0, "leave this many of the newest notifications pending (a running API would try to send them)")
	flag.Parse()

	if o.sales < 1 || o.days < 30 {
		return fmt.Errorf("-sales must be at least 1 and -days at least 30")
	}
	if o.listImages {
		return printImagePlan(o.vehiclesDir, o.requirePhotos)
	}
	// Check every picture before touching anything.
	lc, err := loadCatalog(o.vehiclesDir, o.requirePhotos)
	if err != nil {
		return err
	}

	// Refuse production before anything else is read, so a wrong .env can never get further than this line.
	if env := os.Getenv("ENV"); env == "production" || env == "prod" {
		return fmt.Errorf("ENV is %s: demo data is never written there", env)
	}
	realStaff, err := loadStaffFile(o.staffFile)
	if err != nil {
		return err
	}
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	switch cfg.Env {
	case "production":
		return fmt.Errorf("ENV is production: demo data is never written there")
	case "staging":
		if !o.yes {
			return fmt.Errorf("ENV is staging: run again with -yes to confirm that this environment may receive demo data")
		}
	}
	st, err := newStores(cfg)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	target := cfg.DatabaseURL
	if u, err := url.Parse(cfg.DatabaseURL); err == nil {
		target = u.Host + u.Path
	}
	var existing int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM employees WHERE business_email LIKE '%@' || $1`, employeeDomain).Scan(&existing); err != nil {
		return err
	}
	if existing > 0 {
		return fmt.Errorf("the seed data is already in %s (%d seed employees): reset the database to seed again", target, existing)
	}

	if err := checkTaken(ctx, pool, realStaff); err != nil {
		return err
	}

	fmt.Printf("Seeding %s (ENV=%s)\n  files: %s\n", target, cfg.Env, st.describe)
	if len(realStaff) > 0 {
		fmt.Printf("  staff file: %d real people from %s\n", len(realStaff), o.staffFile)
	}
	if len(lc.drawn) > 0 {
		fmt.Printf("  pictures: %d of %d colors have no real photo yet and get a drawn placeholder (make seed ARGS=\"-list-images\")\n",
			len(lc.drawn), countSpecColors(lc.spec))
	}
	for _, w := range lc.warnings {
		fmt.Println("  warning:", w)
	}

	s := newSeeder(ctx, pool, cfg, st, o)
	if err := s.run(lc, realStaff); err != nil {
		return err
	}
	s.report(time.Since(processStart))
	return nil
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func countSpecColors(spec catalogSpec) (n int) {
	for _, m := range spec.Models {
		n += len(m.Colors)
	}
	return
}

// stores are the three buckets of the application, built exactly like the API builds them.
type stores struct {
	catalog, documents, avatars storage.Store
	describe                    string
}

func newStores(cfg config.Config) (stores, error) {
	switch {
	case cfg.R2Configured():
		return stores{
			catalog: storage.NewR2(storage.R2Config{
				AccountID: cfg.R2AccountID, Bucket: cfg.R2CatalogBucket,
				AccessKeyID: cfg.R2CatalogAccessKeyID, SecretAccessKey: cfg.R2CatalogSecretAccessKey, PublicBaseURL: cfg.R2CatalogPublicBaseURL,
			}),
			documents: storage.NewR2(storage.R2Config{
				AccountID: cfg.R2AccountID, Bucket: cfg.R2DocumentsBucket,
				AccessKeyID: cfg.R2DocumentsAccessKeyID, SecretAccessKey: cfg.R2DocumentsSecretAccessKey,
			}),
			avatars: storage.NewR2(storage.R2Config{
				AccountID: cfg.R2AccountID, Bucket: cfg.R2AvatarsBucket,
				AccessKeyID: cfg.R2AvatarsAccessKeyID, SecretAccessKey: cfg.R2AvatarsSecretAccessKey,
			}),
			describe: fmt.Sprintf("Cloudflare R2 (catalog %q, documents %q, avatars %q)", cfg.R2CatalogBucket, cfg.R2DocumentsBucket, cfg.R2AvatarsBucket),
		}, nil
	case cfg.Env == "local" || cfg.Env == "test":
		local := storage.NewLocal(cfg.LocalMediaDir, cfg.MediaBaseURL)
		return stores{
			catalog: local, documents: local, avatars: local,
			describe: fmt.Sprintf("local folder %s (R2 is not configured; the API serves it at /media)", cfg.LocalMediaDir),
		}, nil
	}
	return stores{}, fmt.Errorf("no file storage is configured for ENV=%s: set the R2_* variables", cfg.Env)
}

// seeder holds everything one run needs.
type seeder struct {
	ctx   context.Context
	pool  *pgxpool.Pool
	opts  options
	cfg   config.Config
	rng   rnd
	clk   *clock
	now   time.Time // the real present: the story ends here
	start time.Time // where the story begins
	limit time.Time // the latest moment an event may be given

	auth      *auth.Service
	staff     *staff.Service
	customers *customers.Service
	catalog   *catalog.Service
	sales     *sales.Service
	tasks     *tasks.Service
	docs      *documents.Service
	// dashboard *dashboard.Service

	team     []*member
	admin    *member   // the first admin: acts for the setup work
	admins   []*member // every admin; the story picks among them
	manager  *member
	advisors []*member
	clients  []*client
	cars     []car

	// realEmails are the addresses of the real people: their notifications must never be left to be sent.
	realEmails map[string]bool

	timings []stepTiming

	unique map[string]bool
	seq    map[string]int

	stats struct {
		employees, customers, activated, models, sales, completed, cancelled, reopenedSales int
		tasks, documents, logins, failedLogins, lockouts, resets, customerLogins            int
		notifications                                                                       int
	}
}

func newSeeder(ctx context.Context, pool *pgxpool.Pool, cfg config.Config, st stores, o options) *seeder {
	now := time.Now().UTC().Truncate(time.Second)
	clk := &clock{t: now}
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	notifier := stamped{clk: clk}
	gate := sales.Gate{}

	authSvc := auth.NewService(auth.Deps{
		DB: pool, JWTSecret: cfg.JWTSecret, AppBaseURL: cfg.AppBaseURL,
		PortalBaseURL: cfg.PortalBaseURL, Notifier: notifier, Logger: logger, Now: clk.Now,
	})
	docs := documents.NewService(documents.Deps{DB: pool, Store: st.documents, Sales: gate, Logger: logger, Now: clk.Now})
	return &seeder{
		ctx: ctx, pool: pool, opts: o, cfg: cfg, rng: newRnd(o.seed), clk: clk, now: now,
		start: now.Add(-days(float64(o.days))), limit: now.Add(-30 * time.Minute),
		auth:      authSvc,
		staff:     staff.NewService(staff.Deps{DB: pool, Activation: authSvc, Access: authSvc, Avatars: st.avatars, Logger: logger, Now: clk.Now}),
		customers: customers.NewService(customers.Deps{DB: pool, Activation: authSvc, Access: authSvc, Logger: logger, Now: clk.Now}),
		catalog:   catalog.NewService(catalog.Deps{DB: pool, Store: st.catalog, Logger: logger, Now: clk.Now}),
		sales: sales.NewService(sales.Deps{
			DB: pool, Images: st.catalog, Documents: docs, DocumentStore: st.documents,
			Notifier: notifier, Logger: logger, Now: clk.Now,
		}),
		tasks: tasks.NewService(tasks.Deps{DB: pool, Sales: gate, Documents: docs, Notifier: notifier, Logger: logger, Now: clk.Now}),
		docs:  docs,
		// dashboard:  dashboard.NewService(dashboard.Deps{DB: pool, Logger: logger}),
		unique:     map[string]bool{},
		realEmails: map[string]bool{},
		seq:        map[string]int{},
	}
}

func (s *seeder) logf(format string, args ...any) { fmt.Printf("  "+format+"\n", args...) }

// fresh returns a value made by gen that has not been used before under this kind (identifiers that the
// application requires to be unique: VINs, plates, operation numbers...).
func (s *seeder) fresh(kind string, gen func() string) string {
	for {
		v := gen()
		if k := kind + "|" + v; !s.unique[k] {
			s.unique[k] = true
			return v
		}
	}
}

func (s *seeder) next(kind string, from int) int {
	if s.seq[kind] == 0 {
		s.seq[kind] = from
	}
	s.seq[kind] += 1 + s.rng.IntN(3)
	return s.seq[kind]
}

// run is the whole story, in order.
func (s *seeder) run(lc *loadedCatalog, real []realPerson) error {
	steps := []struct {
		name string
		fn   func() error
	}{
		{"team", func() error { return s.seedTeam(real) }},
		{"catalog", func() error { return s.seedCatalog(lc) }},
		{"sales", s.seedSales},
		{"sign-in activity", s.seedTraffic},
		{"departures", s.seedDepartures},
		{"notification outcomes", s.finishNotifications},
	}
	for _, step := range steps {
		fmt.Printf("%s…\n", step.name)
		began := time.Now()
		if err := step.fn(); err != nil {
			return fmt.Errorf("%s: %w", step.name, err)
		}
		took := time.Since(began)
		s.timings = append(s.timings, stepTiming{step.name, took})
		fmt.Printf("  done in %s\n", formatDuration(took))
	}
	return nil
}

// stepTiming is how long one phase of the run took.
type stepTiming struct {
	name string
	took time.Duration
}

// formatDuration keeps short times precise and long ones readable: 850ms, 4.2s, 51s, 3m12s.
func formatDuration(d time.Duration) string {
	switch {
	case d < time.Second:
		return d.Round(10 * time.Millisecond).String()
	case d < 10*time.Second:
		return d.Round(100 * time.Millisecond).String()
	case d < time.Minute:
		return d.Round(time.Second).String()
	}
	d = d.Round(time.Second)
	return fmt.Sprintf("%dm%02ds", int(d.Minutes()), int(d.Seconds())%60)
}

// checkTaken reports, before anything is written, any document number or email of the team that the database
// already has (a real admin you created yourself, for instance), instead of failing half way through.
func checkTaken(ctx context.Context, pool *pgxpool.Pool, real []realPerson) error {
	var docs, mails []string
	for _, spec := range append(append([]memberSpec{}, teamSpecs...), realSpecs(real)...) {
		docs = append(docs, spec.doc)
		mails = append(mails, strings.ToLower(spec.email()))
	}
	rows, err := pool.Query(ctx, `SELECT document_number, business_email FROM employees
		WHERE document_number = ANY($1) OR lower(business_email) = ANY($2) ORDER BY document_number`, docs, mails)
	if err != nil {
		return err
	}
	defer rows.Close()
	var taken []string
	for rows.Next() {
		var doc, mail string
		if err := rows.Scan(&doc, &mail); err != nil {
			return err
		}
		taken = append(taken, doc+" ("+mail+")")
	}
	if len(taken) > 0 {
		return fmt.Errorf("these employees already exist in the database: %s.\nReset the database, or take them out of the staff file", strings.Join(taken, ", "))
	}
	return rows.Err()
}
