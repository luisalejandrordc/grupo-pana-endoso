import type { ReactElement } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Customized,
  DefaultTooltipContent,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { durationText, percent } from "./labels";

/*
 * Every chart is a thin wrapper over Recharts that reads its colors from the design tokens, so the dashboard
 * matches the rest of the app. Each one is announced to screen readers by a plain-text summary (`summary`),
 * because the drawing itself is not readable by them.
 */

export const color = {
  created: "var(--doing)",
  completed: "var(--done)",
  cancelled: "var(--brand)",
  neutral: "var(--ink-4)",
  active: "var(--doing)",
  warn: "var(--warn)",
  onTime: "var(--done)",
  approaching: "var(--warn)",
  overdue: "var(--brand)",
  notStarted: "var(--ink-4)",
};

const axis = { fontSize: 12, fill: "var(--ink-3)" };
const grid = "var(--line)";

export interface Series {
  key: string;
  label: string;
  color: string;
}

const number = (v: unknown) =>
  typeof v === "number" ? v.toLocaleString("es-PE") : String(v ?? "");

function Frame({
  summary,
  height,
  children,
}: {
  summary: string;
  height: number;
  children: ReactElement;
}) {
  return (
    <div role="img" aria-label={summary} className="chart-frame">
      <ResponsiveContainer width="100%" height={height}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}

/**
 * The highlight of the hovered category for a chart that has lines. A BarChart draws it as a band by itself, but
 * a ComposedChart draws a vertical line, so this draws the band: the plot's width split among the categories.
 */
function BandCursor({
  points,
  top,
  height,
  width,
  count,
}: {
  points?: { x: number }[];
  top?: number;
  height?: number;
  width?: number;
  count: number;
}) {
  if (!points?.length || !count || width === undefined) return null;
  const band = width / count;
  return (
    <rect
      x={points[0].x - band / 2}
      y={top}
      width={band}
      height={height}
      fill="var(--surface-3)"
      pointerEvents="none"
    />
  );
}

/**
 * Vertical grouped or stacked bars over a category axis (months, tasks...), with optional lines drawn over them
 * on the same axis.
 */
export function ColumnChart({
  data,
  xKey,
  series,
  summary,
  stacked = false,
  height = 260,
  format = number,
  titleKey,
  xInterval = 0,
  lines = [],
}: {
  data: Record<string, string | number>[];
  xKey: string;
  series: Series[];
  /** Series drawn as lines over the bars, like a total or a difference. */
  lines?: Series[];
  summary: string;
  stacked?: boolean;
  height?: number;
  format?: (value: unknown) => string;
  /** A field of each row to show as the tooltip's title instead of the axis label. */
  titleKey?: string;
  xInterval?: number | "preserveStartEnd";
}) {
  const Chart = lines.length > 0 ? ComposedChart : BarChart;
  return (
    <Frame summary={summary} height={height}>
      <Chart
        data={data}
        margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
        accessibilityLayer
      >
        <CartesianGrid stroke={grid} vertical={false} />
        <XAxis
          dataKey={xKey}
          tick={axis}
          tickLine={false}
          axisLine={{ stroke: grid }}
          interval={xInterval}
        />
        <YAxis
          tick={axis}
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
          tickFormatter={(v) => format(v)}
        />
        <Tooltip
          formatter={(v) => format(v)}
          labelFormatter={(label, payload) =>
            titleKey
              ? String(payload?.[0]?.payload?.[titleKey] ?? label)
              : label
          }
          cursor={
            lines.length > 0 ? (
              <BandCursor count={data.length} />
            ) : (
              { fill: "var(--surface-3)" }
            )
          }
        />
        {series.length + lines.length > 1 && (
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        )}
        {series.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={s.color}
            stackId={stacked ? "all" : undefined}
            radius={stacked ? 0 : [4, 4, 0, 0]}
            maxBarSize={36}
          />
        ))}
        {lines.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={s.color}
            strokeWidth={2}
            dot={{ r: 3, fill: s.color }}
            activeDot={{ r: 5 }}
          />
        ))}
      </Chart>
    </Frame>
  );
}

/**
 * Horizontal bars, one row per label, for rankings and for "where are the sales now". A row may leave a value
 * null (nothing to measure, like the cycle of an advisor with no completed sale): it then has no bar.
 */
export function RowChart({
  data,
  series,
  summary,
  stacked = false,
  labelWidth = 150,
  rowHeight = 34,
  format = number,
  tickFormat = format,
  allowDecimals = false,
  share = false,
  extra = [],
}: {
  data: Record<string, string | number | null>[];
  series: Series[];
  summary: string;
  stacked?: boolean;
  labelWidth?: number;
  rowHeight?: number;
  /** How a value reads in the tooltip. */
  format?: (value: unknown) => string;
  /** How a value reads on the axis; the tooltip's format by default. */
  tickFormat?: (value: unknown) => string;
  allowDecimals?: boolean;
  /**
   * Stacks every row to 100%, to compare proportions rather than amounts. The axis then reads in percent and
   * the tooltip tells each part as "number (percentage of the row)".
   */
  share?: boolean;
  /** More lines for the tooltip, one per entry, under the bars' own: a field of the row told as text. */
  extra?: {
    label: string;
    value: (row: Record<string, string | number | null>) => string;
  }[];
}) {
  const height = Math.max(120, data.length * rowHeight + 36);
  const shareText = (value: unknown, row?: Record<string, unknown>) => {
    const total = series.reduce((n, s) => n + Number(row?.[s.key] ?? 0), 0);
    return total > 0
      ? `${format(value)} (${percent((Number(value) / total) * 100)})`
      : format(value);
  };
  return (
    <Frame summary={summary} height={height}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 16, left: 0, bottom: 0 }}
        stackOffset={share ? "expand" : undefined}
        accessibilityLayer
      >
        <CartesianGrid stroke={grid} horizontal={false} />
        <XAxis
          type="number"
          tick={axis}
          tickLine={false}
          axisLine={false}
          allowDecimals={allowDecimals}
          // Stacked to 100% the axis is a share, 0 to 1; left alone it follows the raw sums and runs past 100 %.
          domain={share ? [0, 1] : [0, "dataMax"]}
          ticks={share ? [0, 0.25, 0.5, 0.75, 1] : undefined}
          tickFormatter={(v) =>
            share ? `${Math.round(Number(v) * 100)} %` : tickFormat(v)
          }
        />
        <YAxis
          type="category"
          dataKey="label"
          width={labelWidth}
          tick={axis}
          tickLine={false}
          axisLine={{ stroke: grid }}
          interval={0}
        />
        <Tooltip
          formatter={(v, _name, item) =>
            share
              ? shareText(v, item?.payload as Record<string, unknown>)
              : format(v)
          }
          content={
            extra.length === 0
              ? undefined
              : (props) => {
                  const payload = props.payload ?? [];
                  const row = payload[0]?.payload as
                    Record<string, string | number | null> | undefined;
                  const lines = row
                    ? extra.map((e) => ({
                        name: e.label,
                        value: e.value(row),
                        dataKey: `extra-${e.label}`,
                        formatter: (v: unknown) => String(v),
                      }))
                    : [];
                  return (
                    <DefaultTooltipContent
                      {...props}
                      payload={[...payload, ...lines] as typeof payload}
                    />
                  );
                }
          }
          cursor={{ fill: "var(--surface-3)" }}
        />
        {series.length > 1 && (
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        )}
        {series.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={s.color}
            stackId={stacked || share ? "all" : undefined}
            radius={stacked || share ? 0 : [0, 4, 4, 0]}
            maxBarSize={22}
          />
        ))}
      </BarChart>
    </Frame>
  );
}

// ---- time per task ---------------------------------------------------------------------------------------

export interface TimeRow {
  label: string;
  /** What is drawn: zero when there is no data. */
  wait: number;
  work: number;
  /** What is told: null when there is no data. */
  waitRaw: number | null;
  workRaw: number | null;
  /** The recommended duration in hours, null for a task without a deadline. */
  recommended: number | null;
  /** Completed tasks the medians come from. */
  completed: number;
}

interface AxisLike {
  scale: ((value: string | number) => number) & { bandwidth?: () => number };
}

/**
 * The recommended duration of each task, drawn as a short vertical line across its bar. Every task has its own
 * deadline, so the line cannot be one for the whole chart: it is placed row by row with the chart's own scales.
 */
function RecommendedMarks({
  rows,
  xAxisMap,
  yAxisMap,
}: {
  rows: TimeRow[];
  xAxisMap?: Record<string, AxisLike>;
  yAxisMap?: Record<string, AxisLike>;
}) {
  const x = xAxisMap && Object.values(xAxisMap)[0];
  const y = yAxisMap && Object.values(yAxisMap)[0];
  if (!x?.scale || !y?.scale) return null;
  const band =
    typeof y.scale.bandwidth === "function" ? y.scale.bandwidth() : 24;
  return (
    <g>
      {rows.map((row) => {
        if (row.recommended === null) return null;
        const cx = x.scale(row.recommended);
        const top = y.scale(row.label);
        if (!Number.isFinite(cx) || !Number.isFinite(top)) return null;
        return (
          <line
            key={row.label}
            x1={cx}
            x2={cx}
            y1={top + band * 0.08}
            y2={top + band * 0.92}
            stroke="var(--ink)"
            strokeWidth={2.5}
          >
            <title>{`Plazo recomendado: ${durationText(row.recommended)}`}</title>
          </line>
        );
      })}
    </g>
  );
}

function TimeTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: TimeRow }[];
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tip">
      <strong>{row.label}</strong>
      <dl>
        <dt>Espera (mediana)</dt>
        <dd>{durationText(row.waitRaw)}</dd>
        <dt>Trabajo (mediana)</dt>
        <dd>{durationText(row.workRaw)}</dd>
        {row.recommended !== null && (
          <>
            <dt>Plazo recomendado</dt>
            <dd>{durationText(row.recommended)}</dd>
          </>
        )}
        <dt>Tareas consideradas</dt>
        <dd>{row.completed}</dd>
      </dl>
    </div>
  );
}

/**
 * Where each task spends its time: the median wait before someone starts it, then the median work until it is
 * done, stacked in one bar, with a line at the task's recommended duration when it has one. It only covers
 * completed tasks, because only those have a start and an end.
 */
export function TimeChart({
  data,
  summary,
}: {
  data: TimeRow[];
  summary: string;
}) {
  const maxRecommended = Math.max(0, ...data.map((r) => r.recommended ?? 0));
  const height = Math.max(160, data.length * 36 + 40);
  // A BarChart, not a ComposedChart: only the former highlights the hovered row instead of drawing a line.
  return (
    <>
      <Frame summary={summary} height={height}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 16, left: 0, bottom: 0 }}
          accessibilityLayer
        >
          <CartesianGrid stroke={grid} horizontal={false} />
          <XAxis
            type="number"
            domain={[0, (max: number) => Math.max(max, maxRecommended)]}
            tick={axis}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => durationText(v)}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={230}
            tick={axis}
            tickLine={false}
            axisLine={{ stroke: grid }}
            interval={0}
          />
          <Tooltip
            content={<TimeTooltip />}
            cursor={{ fill: "var(--surface-3)" }}
          />
          <Bar
            dataKey="wait"
            name="Espera (mediana)"
            stackId="time"
            fill={color.notStarted}
            maxBarSize={22}
          />
          <Bar
            dataKey="work"
            name="Trabajo (mediana)"
            stackId="time"
            fill={color.created}
            maxBarSize={22}
          />
          <Customized component={<RecommendedMarks rows={data} />} />
        </BarChart>
      </Frame>
      <ul className="chart-legend" aria-hidden="true">
        <li>
          <i className="swatch" style={{ background: color.notStarted }} />{" "}
          Espera antes de iniciar
        </li>
        <li>
          <i className="swatch" style={{ background: color.created }} /> Trabajo
          hasta completar
        </li>
        <li>
          <i className="swatch swatch-line" /> Plazo recomendado
        </li>
      </ul>
    </>
  );
}

/** The share of each part in a whole, as a pie. Parts with nothing in them are left out. */
export function ShareChart({
  data,
  summary,
  height = 260,
}: {
  data: { name: string; value: number; color: string }[];
  summary: string;
  height?: number;
}) {
  const parts = data.filter((d) => d.value > 0);
  return (
    <Frame summary={summary} height={height}>
      <PieChart>
        <Pie
          data={parts}
          dataKey="value"
          nameKey="name"
          outerRadius="78%"
          stroke="var(--surface)"
          label={({ percent }) => `${Math.round((percent ?? 0) * 100)} %`}
        >
          {parts.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
        </Pie>
        <Tooltip formatter={(v) => `${number(v)} ventas`} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </Frame>
  );
}
