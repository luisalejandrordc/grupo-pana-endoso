package main

import (
	"fmt"
	"math"
	"math/rand/v2"
	"time"
)

// lima is fixed because Peru has no daylight saving time (the dashboard makes the same choice).
var lima = time.FixedZone("America/Lima", -5*60*60)

// clock is the time every service sees. The seed moves it through the story of each sale, so tasks start, wait,
// finish and run late at believable moments in the past while the data still goes through the same services,
// rules and audit trail as in the application.
type clock struct{ t time.Time }

func (c *clock) Now() time.Time { return c.t }

func hours(h float64) time.Duration { return time.Duration(h * float64(time.Hour)) }

func days(d float64) time.Duration { return hours(d * 24) }

// rnd wraps the random source so every draw comes from one seed and two runs tell the same story.
type rnd struct{ *rand.Rand }

func newRnd(seed uint64) rnd { return rnd{rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15))} }

func (r rnd) chance(p float64) bool { return r.Float64() < p }

func (r rnd) between(a, b float64) float64 { return a + r.Float64()*(b-a) }

// weighted returns an index chosen with the given weights.
func (r rnd) weighted(w []float64) int {
	total := 0.0
	for _, v := range w {
		total += v
	}
	x := r.Float64() * total
	for i, v := range w {
		if x < v {
			return i
		}
		x -= v
	}
	return len(w) - 1
}

func pick[T any](r rnd, xs []T) T { return xs[r.IntN(len(xs))] }

// digits returns n random digits.
func (r rnd) digits(n int) string {
	b := make([]byte, n)
	for i := range b {
		b[i] = byte('0' + r.IntN(10))
	}
	return string(b)
}

func (r rnd) from(chars string, n int) string {
	b := make([]byte, n)
	for i := range b {
		b[i] = chars[r.IntN(len(chars))]
	}
	return string(b)
}

// work moves t forward to a moment when people work: Monday to Friday 08:00–19:00 and Saturday 08:00–13:00, Lima
// time. A time that already falls inside working hours is returned unchanged.
func (r rnd) work(t time.Time) time.Time {
	l := t.In(lima)
	for i := 0; i < 8; i++ {
		day := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, lima)
		closing := 19
		if l.Weekday() == time.Saturday {
			closing = 13
		}
		switch {
		case l.Weekday() == time.Sunday:
			l = day.AddDate(0, 0, 1).Add(hours(8 + r.between(0, 4.5)))
		case l.Hour() < 8:
			l = day.Add(hours(8 + r.between(0, 4.5)))
		case l.Hour() >= closing:
			l = day.AddDate(0, 0, 1).Add(hours(8 + r.between(0, 4.5)))
		default:
			return l.UTC()
		}
	}
	return l.UTC()
}

// date formats the Lima calendar date of t, the way task dates are typed in the application.
func date(t time.Time) string { return t.In(lima).Format("2006-01-02") }

// cents is an amount of money in hundredths of a dollar; amounts never travel as floats.
type cents int64

func usd(v cents) string { return fmt.Sprintf("%d.%02d", int64(v)/100, int64(v)%100) }

func dollars(d float64) cents { return cents(math.Round(d)) * 100 }

// roundTo rounds an amount in dollars to a multiple of step dollars.
func roundTo(d, step float64) cents { return dollars(math.Round(d/step) * step) }
