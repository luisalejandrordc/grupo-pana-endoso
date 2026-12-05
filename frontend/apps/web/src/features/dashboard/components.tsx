import { useEffect, useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Badge, ErrorState, Icon, formatDateTime } from "@endosoflow/ui";
import { errorText } from "@endosoflow/api";
import { changePercent, changeText, pointsText } from "./format";
import { percent } from "./labels";

export type KpiTone = "neutral" | "late" | "warn" | "done";

/** A small "i" that explains a number on hover or focus. Only worth adding where the meaning is not obvious. */
export function InfoTip({ text }: { text: string }) {
  const id = useId();
  return (
    <span
      className="info-tip"
      tabIndex={0}
      role="img"
      aria-label="Qué significa"
      aria-describedby={id}
    >
      <Icon name="info" size={15} />
      <span role="tooltip" id={id} className="info-tip-bubble">
        {text}
      </span>
    </span>
  );
}

/**
 * One headline number. `info` explains it when its meaning is not obvious; `footer` is the line under the
 * number (a comparison, a share of something). A snapshot describes today and ignores the period, so outside a
 * section that already says so (like "Ahora") it can carry a "Hoy" marker.
 */
export function KpiCard({
  label,
  value,
  hint,
  footer,
  info,
  tone = "neutral",
  snapshot = false,
  to,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  footer?: ReactNode;
  info?: string;
  tone?: KpiTone;
  snapshot?: boolean;
  /** Where the card leads, when the number has a list behind it. */
  to?: string;
}) {
  const body = (
    <>
      <span className="kpi-head">
        <span className="kpi-label">{label}</span>
        {(snapshot || info) && (
          <span className="kpi-aside">
            {snapshot && <Badge plain>Hoy</Badge>}
            {info && <InfoTip text={info} />}
          </span>
        )}
      </span>
      <strong className="kpi-value">{value}</strong>
      {footer}
      {hint && <span className="kpi-hint">{hint}</span>}
    </>
  );
  const className = `kpi is-${tone}${to ? " is-link" : ""}`;
  return to ? (
    <Link className={className} to={to}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Which direction of change is good news for a number: more sales completed is, more cancelled is not. */
export type Good = "up" | "down" | "neutral";

/**
 * The line under a period card: how the number moved against the previous period, and what it was. Green is a
 * change for the better, red for the worse, gray when neither (or nothing to compare with). `format` writes the
 * earlier value, for numbers that are not plain counts.
 */
export function Comparison({
  current,
  previous,
  good,
  format = String,
}: {
  current: number | null;
  previous: number | null;
  good: Good;
  format?: (value: number) => string;
}) {
  const before = previous === null ? "—" : format(previous);
  const pct =
    current === null || previous === null
      ? null
      : changePercent(current, previous);
  if (pct === null)
    return (
      <span className="delta is-flat">
        <span>Antes: {before}</span>
      </span>
    );
  return (
    <Delta
      direction={Math.sign(pct)}
      good={good}
      text={changeText(pct)}
      before={before}
    />
  );
}

/**
 * Like Comparison, for a percentage: the change is in percentage points, because "+3 %" of 80 % would be
 * ambiguous.
 */
export function RateComparison({
  current,
  previous,
  good,
}: {
  current: number | null;
  previous: number | null;
  good: Good;
}) {
  const before = previous === null ? "—" : percent(previous);
  if (current === null || previous === null)
    return (
      <span className="delta is-flat">
        <span>Antes: {before}</span>
      </span>
    );
  const diff = Math.round((current - previous) * 10) / 10;
  return (
    <Delta
      direction={Math.sign(diff)}
      good={good}
      text={pointsText(diff)}
      before={before}
    />
  );
}

function Delta({
  direction,
  good,
  text,
  before,
}: {
  direction: number;
  good: Good;
  text: string;
  before: string;
}) {
  const where = direction > 0 ? "up" : direction < 0 ? "down" : "flat";
  const tone =
    where === "flat" || good === "neutral"
      ? "flat"
      : where === good
        ? "good"
        : "bad";
  const arrow = where === "up" ? "▲" : where === "down" ? "▼" : "•";
  return (
    <span className={`delta is-${tone}`}>
      <span className="delta-change">
        <span aria-hidden="true">{arrow}</span> {text}
      </span>
      <span>Antes: {before}</span>
    </span>
  );
}

/** A titled group of cards, like "Ahora" or "En el periodo". */
export function KpiSection({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="kpi-section">
      <header className="kpi-section-head">
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </header>
      <div className="dash-kpis dash-kpis-4">{children}</div>
    </section>
  );
}

export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="dash-kpis">{children}</div>;
}

/** A titled panel for a chart or a table, with a line of context and room for a note when there is no data. */
export function ChartCard({
  title,
  subtitle,
  children,
  actions,
  empty,
  emptyText = "Todavía no hay datos para este periodo.",
  className = "",
}: {
  title: string;
  subtitle?: string;
  /** Controls shown at the right of the title, like a switch between two views. */
  actions?: ReactNode;
  children: ReactNode;
  empty?: boolean;
  emptyText?: string;
  className?: string;
}) {
  return (
    <section className={`panel chart-card ${className}`}>
      <header className="chart-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions && <div className="chart-card-actions">{actions}</div>}
      </header>
      {empty ? <p className="chart-empty">{emptyText}</p> : children}
    </section>
  );
}

/** What a tab shows while its numbers load: the shape of the page, so nothing jumps when they arrive. */
export function TabSkeleton() {
  return (
    <div className="stack" aria-busy="true" aria-label="Cargando datos">
      <div className="dash-kpis">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="skeleton skeleton-kpi" />
        ))}
      </div>
      <span className="skeleton skeleton-chart" />
    </div>
  );
}

export function TabError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <ErrorState
      title="No pudimos cargar este panel"
      message={errorText(error)}
      onRetry={onRetry}
    />
  );
}

/** "Actualizado hace..." line with the moment the numbers were computed. */
export function Freshness({ at }: { at: string }) {
  return <p className="dash-fresh">Actualizado: {formatDateTime(at)}</p>;
}

/** How long the "refreshing" look stays on after the request ends, so a refresh that takes a blink is still seen. */
const REFRESH_LOOK_MS = 600;

/** True while `active` and for `lingerMs` after it turns off. */
function useLingering(active: boolean, lingerMs: number) {
  const [lingering, setLingering] = useState(false);
  // Turning on is adjusted while rendering, as the React docs advise for state that follows a prop; an effect
  // would render twice for it.
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setLingering(true);
  }
  // Turning off waits on a timer, and only the timer's callback sets state.
  useEffect(() => {
    if (active || !lingering) return;
    const timer = setTimeout(() => setLingering(false), lingerMs);
    return () => clearTimeout(timer);
  }, [active, lingering, lingerMs]);
  return active || lingering;
}

/**
 * Shows the tab's data when it has it, the skeleton on the first load and the error with a retry otherwise. */
export function TabBody<T>({
  query,
  children,
}: {
  query: {
    data: T | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    isFetching: boolean;
    refetch: () => unknown;
  };
  children: (data: T) => ReactNode;
}) {
  // Any request on top of data already shown dims it: a new filter and the refresh every minute alike.
  const refreshing = useLingering(
    query.isFetching && !query.isPending,
    REFRESH_LOOK_MS,
  );
  if (query.isPending) return <TabSkeleton />;
  if (query.isError && query.data === undefined)
    return (
      <TabError error={query.error} onRetry={() => void query.refetch()} />
    );
  return (
    <div
      className={`stack dash-tab${refreshing ? " is-refreshing" : ""}`}
      aria-busy={refreshing}
    >
      {children(query.data as T)}
    </div>
  );
}
