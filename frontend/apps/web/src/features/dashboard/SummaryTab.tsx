import { Link } from "react-router-dom";
import { Badge, formatDateTime } from "@endosoflow/ui";
import type { BadgeTone } from "@endosoflow/ui";
import {
  ChartCard,
  Comparison,
  Freshness,
  KpiCard,
  KpiSection,
  TabBody,
} from "./components";
import { ColumnChart, RowChart, color } from "./charts";
import { spanText, shareText } from "./format";
import {
  attentionLabels,
  bucketLabel,
  bucketTitle,
  dayText,
  percent,
  trendUnitNames,
} from "./labels";
import { useSummary } from "./queries";
import { useNow } from "./useNow";
import type { AttentionItem, DashboardParams } from "./api";

const kindTone: Record<AttentionItem["kind"], BadgeTone> = {
  overdue: "late",
  approaching: "warn",
  stalled: "neutral",
};

/**
 * How long a task is late, how long it has left, or how long it has waited, counted to the present moment so
 * nobody has to subtract dates in their head. The date it comes from sits underneath.
 */
function TimeCell({ item, now }: { item: AttentionItem; now: number }) {
  if (item.kind === "stalled" && item.waitingSince) {
    const since = new Date(item.waitingSince).getTime();
    return (
      <>
        <strong className="time-wait">
          Hace {spanText(now - since)} sin iniciar
        </strong>
        <span className="cell-sub">
          Disponible desde {formatDateTime(item.waitingSince)}
        </span>
      </>
    );
  }
  if (item.dueDate) {
    const due = new Date(item.dueDate).getTime();
    return now >= due ? (
      <>
        <strong className="time-late">{spanText(now - due)} de retraso</strong>
        <span className="cell-sub">Venció {formatDateTime(item.dueDate)}</span>
      </>
    ) : (
      <>
        <strong className="time-soon">Faltan {spanText(due - now)}</strong>
        <span className="cell-sub">Vence {formatDateTime(item.dueDate)}</span>
      </>
    );
  }
  return null;
}

export function SummaryTab({
  params,
  showAdvisor,
}: {
  params: DashboardParams;
  showAdvisor: boolean;
}) {
  const query = useSummary(params, true);
  const now = useNow();
  return (
    <TabBody query={query}>
      {(data) => {
        const k = data.kpis;
        const before = data.previous;
        const unit = data.trendUnit;
        const resolved = k.completedInPeriod + k.cancelledInPeriod;

        const trend = data.trend.map((p) => ({
          ...p,
          label: bucketLabel(p.start, unit),
          title: bucketTitle(p.start, unit),
        }));
        const hasTrend = trend.some(
          (p) => p.created + p.completed + p.cancelled > 0,
        );

        const milestones = data.milestones.map((m) => ({
          label: `${m.number}. ${m.name} · ${m.activeSales}`,
          onTime: m.onTime,
          approaching: m.approaching,
          overdue: m.overdue,
          stalled: m.stalled,
        }));

        return (
          <>
            <KpiSection title="Ahora">
              <KpiCard
                label="Ventas activas"
                value={k.activeSales}
                to="/sales"
              />
              <KpiCard
                label="Con retraso"
                value={k.overdueTasks}
                tone={k.overdueTasks > 0 ? "late" : "neutral"}
                info="Ventas activas cuya tarea en curso ya pasó su fecha límite."
                hint={`${shareText(k.overdueTasks, k.activeSales)} de las activas`}
              />
              <KpiCard
                label="Por vencer"
                value={k.approachingTasks}
                tone={k.approachingTasks > 0 ? "warn" : "neutral"}
                info="Ventas activas cuya tarea en curso ya consumió el 80 % de su plazo y todavía no vence."
                hint={`${shareText(k.approachingTasks, k.activeSales)} de las activas`}
              />
              <KpiCard
                label="Sin iniciar"
                value={k.stalledTasks}
                info="Ventas activas cuya siguiente tarea pudo empezar hace más de 48 horas y nadie la ha iniciado."
                hint={`${shareText(k.stalledTasks, k.activeSales)} de las activas`}
              />
            </KpiSection>

            <KpiSection
              title="En el periodo"
              note={`Comparado con el periodo anterior (${dayText(before.period.from)} – ${dayText(before.period.to)})`}
            >
              <KpiCard
                label="Creadas"
                value={k.createdInPeriod}
                footer={
                  <Comparison
                    current={k.createdInPeriod}
                    previous={before.createdInPeriod}
                    good="neutral"
                  />
                }
              />
              <KpiCard
                label="Completadas"
                value={k.completedInPeriod}
                tone="done"
                footer={
                  <Comparison
                    current={k.completedInPeriod}
                    previous={before.completedInPeriod}
                    good="up"
                  />
                }
              />
              <KpiCard
                label="Canceladas"
                value={k.cancelledInPeriod}
                footer={
                  <Comparison
                    current={k.cancelledInPeriod}
                    previous={before.cancelledInPeriod}
                    good="down"
                  />
                }
              />
              <KpiCard
                label="Tasa de cierre"
                value={percent(k.closingRate)}
                info="Completadas ÷ (completadas + canceladas) en el periodo. Las ventas que siguen en curso no cuentan."
                hint={`${k.completedInPeriod} de ${resolved} resueltas · antes ${percent(before.closingRate)}`}
              />
            </KpiSection>

            <ChartCard
              title={`Evolución ${trendUnitNames[unit].adjective}`}
              subtitle={`Ventas creadas, completadas y canceladas por ${trendUnitNames[unit].noun}`}
              empty={!hasTrend}
            >
              <ColumnChart
                data={trend}
                xKey="label"
                titleKey="title"
                xInterval={unit === "day" ? "preserveStartEnd" : 0}
                summary={`Ventas por ${trendUnitNames[unit].noun}: ${trend
                  .map(
                    (p) =>
                      `${p.title}, ${p.created} creadas, ${p.completed} completadas, ${p.cancelled} canceladas`,
                  )
                  .join("; ")}`}
                series={[
                  { key: "created", label: "Creadas", color: color.created },
                  {
                    key: "completed",
                    label: "Completadas",
                    color: color.completed,
                  },
                  {
                    key: "cancelled",
                    label: "Canceladas",
                    color: color.cancelled,
                  },
                ]}
              />
            </ChartCard>

            <ChartCard
              title="Dónde están las ventas en curso"
              subtitle="Por hito, según cómo va la tarea actual de cada venta. Hoy."
              empty={k.activeSales === 0}
              emptyText="No hay ventas en curso."
            >
              <RowChart
                data={milestones}
                stacked
                labelWidth={230}
                rowHeight={44}
                summary={`Ventas en curso por hito: ${data.milestones
                  .map(
                    (m) =>
                      `${m.number}. ${m.name}, ${m.activeSales} (${m.onTime} en plazo, ${m.approaching} por vencer, ${m.overdue} con retraso, ${m.stalled} sin iniciar)`,
                  )
                  .join("; ")}`}
                series={[
                  { key: "onTime", label: "En plazo", color: color.onTime },
                  {
                    key: "approaching",
                    label: "Por vencer",
                    color: color.approaching,
                  },
                  {
                    key: "overdue",
                    label: "Con retraso",
                    color: color.overdue,
                  },
                  {
                    key: "stalled",
                    label: "Sin iniciar",
                    color: color.notStarted,
                  },
                ]}
              />
            </ChartCard>

            <ChartCard
              title="Requieren atención"
              subtitle={
                data.attention.total > data.attention.items.length
                  ? `Las ${data.attention.items.length} más urgentes de ${data.attention.total}`
                  : "Tareas con retraso, por vencer o sin iniciar"
              }
              empty={data.attention.total === 0}
              emptyText="Nada pendiente: no hay tareas con retraso ni sin iniciar."
            >
              <div className="table-scroll">
                <table className="table attention-table">
                  <thead>
                    <tr>
                      <th>Venta</th>
                      <th>Cliente</th>
                      <th>Tarea</th>
                      {showAdvisor && <th>Asesor</th>}
                      <th>Estado</th>
                      <th>Tiempo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.attention.items.map((item) => (
                      <tr key={item.saleId}>
                        <td>
                          <Link to={`/sales/${item.saleId}`}>
                            {item.saleCode}
                          </Link>
                          <span className="cell-sub">{item.vehicle}</span>
                        </td>
                        <td>{item.customerName}</td>
                        <td>
                          {item.taskNumber}. {item.taskName}
                        </td>
                        {showAdvisor && <td>{item.advisorName}</td>}
                        <td>
                          <Badge tone={kindTone[item.kind]}>
                            {attentionLabels[item.kind]}
                          </Badge>
                        </td>
                        <td>
                          <TimeCell item={item} now={now} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ChartCard>
            <Freshness at={data.generatedAt} />
          </>
        );
      }}
    </TabBody>
  );
}
