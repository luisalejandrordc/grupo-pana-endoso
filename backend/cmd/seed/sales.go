package main

import (
	"encoding/json"
	"endosoflow/internal/auth"
	"endosoflow/internal/documents"
	"endosoflow/internal/sales"
	"endosoflow/internal/tasks"
	"fmt"
	"math"
	"sort"
	"time"

	"github.com/google/uuid"
)

// client is a customer of the pool once a sale has needed them.
type client struct {
	spec        clientSpec
	id          uuid.UUID
	name        string
	created     bool
	active      bool // the customer opened the welcome link and has a password
	activatedAt time.Time
	uses        int // sales they have
}

// cancelPlan describes a sale that will be cancelled, if the simulation reaches that point before today.
type cancelPlan struct {
	task            int
	category        string
	started         bool    // cancelled with the task under way (otherwise before it starts)
	delayH          float64 // for the not-started case: how long after the task became eligible
	reopenAfterDays float64 // 0 when the sale stays cancelled
}

// plan is what is going to happen to one sale. Whether it all happens depends on how much of it fits before
// today: a sale that began last week simply has not reached task 6 yet.
type plan struct {
	startAt                                  time.Time
	client                                   *client
	advisor                                  *member
	byManager                                bool
	car, version, color                      int
	temperature                              string
	notes                                    string
	cancel                                   *cancelPlan
	reassignTask, restartTask, reopenTask    int
	correctFirst, forgotten, slow            bool
	mismatchPana, mismatchToyota, mismatchIn bool
}

func (s *seeder) seedSales() error {
	for i, spec := range clientSpecs {
		s.clients = append(s.clients, &client{spec: spec})
		if i == 6 || i == 24 {
			s.clients[i].spec.neverActivate = true
		}
	}
	plans := s.makePlans()
	width := len(fmt.Sprint(len(plans)))
	for i, p := range plans {
		if err := s.runSale(p); err != nil {
			return fmt.Errorf("sale %d of %d: %w", i+1, len(plans), err)
		}
		if (i+1)%10 == 0 || i+1 == len(plans) {
			s.logf("%*d / %d sales", width, i+1, len(plans))
		}
	}
	s.logf("%d sales: %d completed, %d cancelled, %d reopened after cancelling; %d tasks completed, %d documents uploaded",
		s.stats.sales, s.stats.completed, s.stats.cancelled, s.stats.reopenedSales, s.stats.tasks, s.stats.documents)
	s.stats.customers = 0
	s.stats.activated = 0
	for _, c := range s.clients {
		if c.created {
			s.stats.customers++
		}
		if c.active {
			s.stats.activated++
		}
	}
	return nil
}

func (s *seeder) makePlans() []*plan {
	n := s.opts.sales
	span := float64(s.opts.days)
	plans := make([]*plan, n)
	for i := range plans {
		ago := 1.5 + (span-1.5)*s.rng.Float64()
		plans[i] = &plan{startAt: s.now.Add(-days(ago))}
	}
	sort.Slice(plans, func(a, b int) bool { return plans[a].startAt.Before(plans[b].startAt) })

	// Every customer buys at least once; the rest of the sales go to returning customers.
	order := s.rng.Perm(len(s.clients))
	slots := s.rng.Perm(n)
	weights := make([]float64, len(s.clients))
	for i, c := range s.clients {
		weights[i] = c.spec.weight
	}
	for k, idx := range slots {
		if k < len(order) {
			plans[idx].client = s.clients[order[k]]
		} else {
			plans[idx].client = s.clients[s.rng.weighted(weights)]
		}
	}

	carWeights := make([]float64, len(s.cars))
	for i, c := range s.cars {
		carWeights[i] = c.weight
	}
	for _, p := range plans {
		p.startAt = s.rng.work(p.startAt)
		p.advisor = s.advisorFor(p.startAt)
		p.byManager = s.rng.chance(0.45)
		p.car = s.rng.weighted(carWeights)
		vw := make([]float64, len(s.cars[p.car].versions))
		for i := range vw {
			vw[i] = 1 / (1 + 0.5*float64(i))
		}
		p.version = s.rng.weighted(vw)
		p.color = s.rng.IntN(len(s.cars[p.car].colors))
		p.temperature = []string{"hot", "warm", "cold"}[s.rng.weighted([]float64{25, 45, 30})]
		if s.rng.chance(0.4) {
			p.notes = pick(s.rng, saleNotes)
		}

	}

	// What happens to the sales is decided by quota, not by independent coin flips: with a few dozen sales,
	// flips would give a very different dashboard from one seed to the next. Each quota is spread over the
	// sales at random.
	n = len(plans)
	quota := func(share float64) int { return int(math.Round(share * float64(n))) }
	draw := func(k int, eligible func(*plan) float64, apply func(*plan)) {
		type keyed struct {
			p   *plan
			key float64
		}
		var all []keyed
		for _, p := range plans {
			if w := eligible(p); w > 0 {
				all = append(all, keyed{p, math.Pow(s.rng.Float64(), 1/w)}) // weighted sample without replacement
			}
		}
		sort.Slice(all, func(a, b int) bool { return all[a].key > all[b].key })
		for i := 0; i < k && i < len(all); i++ {
			apply(all[i].p)
		}
	}
	any := func(*plan) float64 { return 1 }
	temperatureOdds := map[string]float64{"hot": 0.8, "warm": 1.5, "cold": 3.2}
	draw(quota(0.26), func(p *plan) float64 {
		w := temperatureOdds[p.temperature] * p.advisor.spec.cancelBias
		if p.startAt.After(s.now.Add(-days(140))) && p.startAt.Before(s.now.Add(-days(25))) {
			w *= 3 // most of the cancellations should fall inside the dashboard's default window
		}
		return w
	},
		func(p *plan) { p.cancel = s.cancelPlanFor() })
	draw(quota(0.08), any, func(p *plan) { p.reassignTask = 2 + s.rng.IntN(7) })
	draw(quota(0.09), any, func(p *plan) { p.restartTask = pick(s.rng, []int{2, 3, 7, 8, 9, 10}) })
	draw(quota(0.18), any, func(p *plan) { p.reopenTask = pick(s.rng, []int{2, 4, 5, 6, 8, 10}) })
	draw(quota(0.09), any, func(p *plan) { p.correctFirst = true })
	draw(quota(0.08), any, func(p *plan) { p.mismatchPana = true })
	draw(quota(0.04), any, func(p *plan) { p.mismatchToyota = true })
	draw(quota(0.08), any, func(p *plan) { p.mismatchIn = true })
	draw(quota(0.20), any, func(p *plan) { p.slow = true })
	// Only recent sales can still be sitting forgotten today.
	draw(quota(0.15), func(p *plan) float64 {
		if p.startAt.After(s.now.Add(-days(130))) {
			return 1
		}
		return 0
	}, func(p *plan) { p.forgotten = true })
	return plans
}

// advisorFor picks who gets a sale that starts at t among the advisors who work then.
func (s *seeder) advisorFor(t time.Time) *member {
	var pool []*member
	var w []float64
	for _, m := range s.advisors {
		if m.workingAt(t) {
			pool = append(pool, m)
			w = append(w, m.spec.weight)
		}
	}
	if len(pool) == 0 {
		return s.advisors[0]
	}
	return pool[s.rng.weighted(w)]
}

func (s *seeder) cancelPlanFor() *cancelPlan {
	categories := []string{"customer_withdrew", "payment_or_financing_failed", "unit_unavailable", "due_diligence_finding", "registration_error", "other"}
	category := categories[s.rng.weighted([]float64{35, 25, 12, 10, 5, 13})]
	tasksFor := map[string]struct {
		tasks   []int
		weights []float64
	}{
		"customer_withdrew":           {[]int{1, 2, 3, 4, 5, 6, 7, 9}, []float64{2, 3, 3, 3, 1, 1, 1, 1}},
		"payment_or_financing_failed": {[]int{3, 4, 5}, []float64{1, 5, 1}},
		"unit_unavailable":            {[]int{2, 3}, []float64{1, 5}},
		"due_diligence_finding":       {[]int{2, 3}, []float64{5, 1}},
		"registration_error":          {[]int{9, 10}, []float64{1, 4}},
		"other":                       {[]int{1, 2, 3, 4, 5, 6, 7, 8, 9}, []float64{1, 1, 1, 1, 1, 1, 1, 1, 1}},
	}[category]
	c := &cancelPlan{category: category, task: tasksFor.tasks[s.rng.weighted(tasksFor.weights)]}
	c.started = c.task > 1 && s.rng.chance(0.5)
	c.delayH = s.rng.between(4, 70)
	if s.rng.chance(0.22) {
		c.reopenAfterDays = s.rng.between(2, 10)
	}
	return c
}

// saleState is a sale while its story is being told.
type saleState struct {
	p         *plan
	createdAt time.Time
	adv       *member
	sale      *sales.Sale
	cl        *client
	fin       finance
	rec       map[string]string // values typed into tasks that later documents quote
	terminal  bool              // cancelled for the moment: nobody works on it
	// one-off events that already happened
	restarted, reopened, reassigned bool
}

type outcome int

const (
	taskDone outcome = iota
	storyStopped
	saleEnded
)

// at moves the clock to t (snapped to working hours, never backwards) and reports whether that is still
// before today. It also hands the sale over when its advisor leaves the company before t.
func (s *seeder) at(st *saleState, t time.Time) (bool, error) {
	t = s.rng.work(t)
	if st != nil && st.sale != nil && !st.terminal && st.adv.leaveAt != nil && t.After(*st.adv.leaveAt) {
		if err := s.handover(st); err != nil {
			return false, err
		}
	}
	if t.Before(s.clk.t) {
		t = s.clk.t
	}
	if t.After(s.limit) {
		return false, nil
	}
	s.clk.t = t
	return true, nil
}

func (s *seeder) handover(st *saleState) error {
	when := s.rng.work(st.adv.leaveAt.Add(-hours(s.rng.between(24, 96))))
	if when.After(s.clk.t) {
		s.clk.t = when
	}
	to := s.otherAdvisor(st)
	if to == nil {
		return fmt.Errorf("nobody can take over the sales of %s", st.adv.name)
	}
	return s.reassign(st, to, "Traspaso de cartera por la salida del asesor de la empresa.")
}

func (s *seeder) otherAdvisor(st *saleState) *member {
	var pool []*member
	for _, m := range s.advisors {
		if m != st.adv && m.workingAt(s.clk.t) && m.leaveAt == nil {
			pool = append(pool, m)
		}
	}
	if len(pool) == 0 {
		return nil
	}
	return pool[s.rng.IntN(len(pool))]
}

func (s *seeder) reassign(st *saleState, to *member, reason string) error {
	if _, err := s.sales.Reassign(s.ctx, s.manager.actor, st.sale.ID, to.id, reason); err != nil {
		return fmt.Errorf("reassign %s: %w", st.sale.Code, err)
	}
	st.adv = to
	return nil
}

// ensureClient creates the customer the first time they are needed, a little before the sale, and activates
// their portal account a day or so later, as the customer would when the welcome email arrives.
func (s *seeder) ensureClient(c *client, saleAt time.Time) error {
	if c.created {
		return nil
	}
	created := s.rng.work(saleAt.Add(-hours(s.rng.between(2, 30))))
	if !created.Before(saleAt) {
		created = saleAt.Add(-10 * time.Minute)
	}
	s.clk.t = created
	got, err := s.customers.Create(s.ctx, s.manager.actor, c.spec.in)
	if err != nil {
		return fmt.Errorf("customer %s: %w", c.spec.in.DocumentNumber, err)
	}
	c.id, c.name, c.created = got.ID, got.DisplayName, true
	if c.spec.neverActivate {
		return nil
	}
	activateAt := s.rng.work(created.Add(hours(s.rng.between(3, 44))))
	if activateAt.After(s.limit) {
		return nil // too recent: the welcome email is still unopened
	}
	s.clk.t = activateAt
	if err := s.activateCustomer(c.id); err != nil {
		return fmt.Errorf("activate customer %s: %w", c.name, err)
	}
	c.active, c.activatedAt = true, activateAt
	return nil
}

func (s *seeder) runSale(p *plan) error {
	st := &saleState{p: p, adv: p.advisor, cl: p.client, rec: map[string]string{}}
	start := p.startAt
	if err := s.ensureClient(p.client, start); err != nil {
		return err
	}
	s.clk.t = start

	car := s.cars[p.car]
	in := sales.CreateInput{
		CustomerID: p.client.id, VersionID: car.versions[p.version].id, ColorID: car.colors[p.color].id,
		Temperature: p.temperature, Notes: p.notes,
	}
	actor := st.adv.actor
	if p.byManager {
		actor = s.manager.actor
		in.AdvisorID = &st.adv.id
	}
	created, err := s.sales.Create(s.ctx, actor, in)
	if err != nil {
		return fmt.Errorf("create sale: %w", err)
	}
	st.sale = created
	st.createdAt = s.clk.t
	p.client.uses++
	st.fin = s.newFinance(car.versions[p.version].price, p)
	s.stats.sales++

	for n := 1; n <= 13; n++ {
		out, err := s.runTask(st, n)
		if err != nil {
			return fmt.Errorf("%s task %d: %w", created.Code, n, err)
		}
		if out != taskDone {
			break
		}
		if n == 13 {
			s.stats.completed++
		}
	}
	return nil
}

var slaHours = map[int]float64{2: 72, 3: 288, 7: 240, 8: 288, 9: 720, 10: 360}

var workHours = map[int][2]float64{1: {3, 30}, 4: {8, 90}, 5: {4, 40}, 6: {6, 48}, 11: {20, 80}, 12: {20, 70}, 13: {6, 60}}

// duration is how long the task takes from start to completion. For the tasks with a deadline it is a fraction
// of the allowed time: most finish early or close to the deadline, a good share run late.
func (s *seeder) duration(st *saleState, n int) float64 {
	speed := st.adv.spec.speed
	if st.p.slow {
		speed *= 1.5 // a demanding customer or a complicated unit: everything takes longer
	}
	if h, ok := slaHours[n]; ok {
		var f float64
		switch r := s.rng.Float64(); {
		case r < 0.58:
			f = s.rng.between(0.18, 0.6)
		case r < 0.78:
			f = s.rng.between(0.78, 0.96)
		case r < 0.91:
			f = s.rng.between(1.02, 1.35)
		default:
			f = s.rng.between(1.35, 2.0)
		}
		return h * f * speed
	}
	r := workHours[n]
	return s.rng.between(r[0], r[1]) * speed
}

// waitHours is how long a task sits eligible before somebody starts it. Now and then a sale is simply forgotten
// for days, which is what the "stalled" count of the dashboard looks for.
func (s *seeder) waitHours(st *saleState, n int) float64 {
	if n == 1 {
		return s.rng.between(0.2, 5)
	}
	w := 0.3 + s.rng.ExpFloat64()*2.5
	if w > 30 {
		w = 30
	}
	if s.rng.chance(0.10) {
		w = s.rng.between(30, 90)
	}
	return w * st.adv.spec.speed
}

type step struct {
	f      float64
	cancel bool
	do     func() error
}

func (s *seeder) runTask(st *saleState, n int) (outcome, error) {
	p := st.p

	if p.reassignTask == n && !st.reassigned {
		ok, err := s.at(st, s.clk.t.Add(hours(s.rng.between(1, 18))))
		if err != nil || !ok {
			return storyStopped, err
		}
		if to := s.otherAdvisor(st); to != nil {
			if err := s.reassign(st, to, pick(s.rng, reassignReasons)); err != nil {
				return 0, err
			}
		}
		st.reassigned = true
	}

	if c := p.cancel; c != nil && c.task == n && !c.started {
		ok, err := s.at(st, s.clk.t.Add(hours(c.delayH)))
		if err != nil || !ok {
			return storyStopped, err
		}
		resume, err := s.cancelSale(st, n)
		if err != nil {
			return 0, err
		}
		if !resume {
			return saleEnded, nil
		}
		p.cancel = nil
	}

	ok, err := s.at(st, s.clk.t.Add(hours(s.waitHours(st, n))))
	if err != nil || !ok {
		return storyStopped, err
	}
	if _, err := s.tasks.Start(s.ctx, st.adv.actor, st.sale.ID, n); err != nil {
		return 0, fmt.Errorf("start: %w", err)
	}
	started := s.clk.t
	total := s.duration(st, n)
	chunks := s.prepare(st, n)

	if p.restartTask == n && !st.restarted {
		ok, err := s.at(st, started.Add(hours(s.rng.between(0.5, 4))))
		if err != nil || !ok {
			return storyStopped, err
		}
		if _, err := s.tasks.Restart(s.ctx, s.manager.actor, st.sale.ID, n, pick(s.rng, restartReasons)); err != nil {
			return 0, fmt.Errorf("restart: %w", err)
		}
		st.restarted = true
		ok, err = s.at(st, s.clk.t.Add(hours(s.rng.between(2, 20))))
		if err != nil || !ok {
			return storyStopped, err
		}
		if _, err := s.tasks.Start(s.ctx, st.adv.actor, st.sale.ID, n); err != nil {
			return 0, fmt.Errorf("start again: %w", err)
		}
		started = s.clk.t
	}

	var steps []step
	for i, chunk := range chunks {
		f := 0.08 + 0.5*float64(i)/float64(len(chunks)) + s.rng.between(0, 0.1)
		steps = append(steps, step{f: f, do: func() error { return s.save(st, n, st.adv.actor, chunk, "") }})
	}
	steps = append(steps, step{f: s.rng.between(0.62, 0.92), do: func() error { return s.upload(st, n) }})
	if s.rng.chance(0.1) {
		note := pick(s.rng, taskNotes)
		steps = append(steps, step{f: 0.3, do: func() error {
			_, err := s.tasks.SaveNotes(s.ctx, st.adv.actor, st.sale.ID, n, note)
			return err
		}})
	}
	if c := p.cancel; c != nil && c.task == n && c.started {
		steps = append(steps, step{f: 0.55, cancel: true})
	}
	sort.SliceStable(steps, func(a, b int) bool { return steps[a].f < steps[b].f })

	for _, stp := range steps {
		ok, err := s.at(st, started.Add(hours(stp.f*total)))
		if err != nil || !ok {
			return storyStopped, err
		}
		if stp.cancel {
			resume, err := s.cancelSale(st, n)
			if err != nil {
				return 0, err
			}
			if !resume {
				return saleEnded, nil
			}
			p.cancel = nil
			started = s.clk.t.Add(-hours(stp.f * total))
			continue
		}
		if err := stp.do(); err != nil {
			return 0, err
		}
	}

	ok, err = s.at(st, started.Add(hours(total)))
	if err != nil || !ok {
		return storyStopped, err
	}
	if _, err := s.tasks.Complete(s.ctx, st.adv.actor, st.sale.ID, n); err != nil {
		return 0, fmt.Errorf("complete: %w", err)
	}
	s.stats.tasks++

	if n == 1 && p.correctFirst {
		if ok, err := s.at(st, s.clk.t.Add(hours(s.rng.between(1, 6)))); err != nil || !ok {
			return storyStopped, err
		}
		bump := dollars(float64(100 * (1 + s.rng.IntN(5))))
		st.fin.accessory += bump
		st.fin.quoted += bump
		err := s.save(st, 1, s.manager.actor, map[string]any{"accessoryAmount": usd(st.fin.accessory)}, pick(s.rng, correctionReasons))
		if err != nil {
			return 0, fmt.Errorf("correct task 1: %w", err)
		}
	}

	// A forgotten sale: nobody picks up the next task, which has been waiting for two to seven days by now.
	if p.forgotten && n < 13 && s.clk.t.After(s.limit.Add(-hours(170))) && s.clk.t.Before(s.limit.Add(-hours(52))) {
		return storyStopped, nil
	}

	if p.reopenTask == n && !st.reopened && n < 13 {
		if ok, err := s.at(st, s.clk.t.Add(hours(s.rng.between(3, 40)))); err != nil || !ok {
			return taskDone, err
		}
		if _, err := s.tasks.Reopen(s.ctx, s.manager.actor, st.sale.ID, n, reopenReasons[n]); err != nil {
			return 0, fmt.Errorf("reopen: %w", err)
		}
		st.reopened = true
		if ok, err := s.at(st, s.clk.t.Add(hours(s.rng.between(2, 20)))); err != nil || !ok {
			return storyStopped, err
		}
		if err := s.replaceDocument(st, n); err != nil {
			return 0, err
		}
		if ok, err := s.at(st, s.clk.t.Add(hours(s.rng.between(1, 16)))); err != nil || !ok {
			return storyStopped, err
		}
		if _, err := s.tasks.Complete(s.ctx, st.adv.actor, st.sale.ID, n); err != nil {
			return 0, fmt.Errorf("complete again: %w", err)
		}
	}
	return taskDone, nil
}

// cancelActor follows the application's rules: an advisor may cancel their own sale up to task 3, a manager up to
// task 6, and only an admin after that.
func (s *seeder) cancelActor(st *saleState, n int) auth.Actor {
	switch {
	case n <= 3 && s.rng.chance(0.55):
		return st.adv.actor
	case n <= 6:
		return s.manager.actor
	}
	return s.anyAdmin().actor
}

// anyAdmin picks one of the admins, so the audit trail shows both of them working.
func (s *seeder) anyAdmin() *member { return s.admins[s.rng.IntN(len(s.admins))] }

// cancelSale cancels and, when planned, brings the sale back a few days later. It reports whether the sale goes on.
func (s *seeder) cancelSale(st *saleState, n int) (bool, error) {
	c := st.p.cancel
	if _, err := s.sales.Cancel(s.ctx, s.cancelActor(st, n), st.sale.ID, c.category, pick(s.rng, cancelTexts[c.category])); err != nil {
		return false, fmt.Errorf("cancel: %w", err)
	}
	st.terminal = true
	s.stats.cancelled++
	if c.reopenAfterDays <= 0 {
		return false, nil
	}
	ok, err := s.at(st, s.clk.t.Add(days(c.reopenAfterDays)))
	if err != nil || !ok {
		return false, err
	}
	actor := s.manager.actor
	if n > 6 {
		actor = s.anyAdmin().actor
	}
	if _, err := s.sales.Reopen(s.ctx, actor, st.sale.ID, pick(s.rng, cancelReopenReasons)); err != nil {
		return false, fmt.Errorf("reopen sale: %w", err)
	}
	st.terminal = false
	s.stats.cancelled--
	s.stats.reopenedSales++
	return true, nil
}

// save writes one group of fields of a task. The version is read first, like the interface does.
func (s *seeder) save(st *saleState, n int, actor auth.Actor, chunk map[string]any, reason string) error {
	detail, err := s.tasks.Get(s.ctx, actor, st.sale.ID, n)
	if err != nil {
		return fmt.Errorf("read task: %w", err)
	}
	raw, err := json.Marshal(chunk)
	if err != nil {
		return err
	}
	if _, err := s.tasks.SaveData(s.ctx, actor, st.sale.ID, n, tasks.SaveInput{Version: &detail.Version, Reason: reason, Data: raw}); err != nil {
		return fmt.Errorf("save data %v: %w", chunk, err)
	}
	return nil
}

// upload attaches every document the task still needs.
func (s *seeder) upload(st *saleState, n int) error {
	detail, err := s.tasks.Get(s.ctx, st.adv.actor, st.sale.ID, n)
	if err != nil {
		return err
	}
	for _, slot := range detail.Documents {
		if !slot.Required || slot.File != nil {
			continue
		}
		if err := s.putDocument(st, n, slot, ""); err != nil {
			return err
		}
	}
	return nil
}

// replaceDocument swaps the first uploaded file of a reopened task for a corrected one.
func (s *seeder) replaceDocument(st *saleState, n int) error {
	detail, err := s.tasks.Get(s.ctx, st.adv.actor, st.sale.ID, n)
	if err != nil {
		return err
	}
	for _, slot := range detail.Documents {
		if slot.File != nil {
			return s.putDocument(st, n, slot, "corrected")
		}
	}
	return nil
}

func (s *seeder) putDocument(st *saleState, n int, slot tasks.DocumentSlot, variant string) error {
	name, data := s.documentFile(st, n, slot, variant)
	_, _, err := s.docs.Upload(s.ctx, st.adv.actor, documents.UploadInput{
		SaleID: st.sale.ID, Number: n, Slot: slot.SlotCode, FileName: name, Data: data,
	})
	if err != nil {
		return fmt.Errorf("upload %s: %w", slot.SlotCode, err)
	}
	s.stats.documents++
	return nil
}
