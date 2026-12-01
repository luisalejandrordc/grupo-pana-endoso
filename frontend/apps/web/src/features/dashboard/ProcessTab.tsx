import { useState } from "react";
import { Badge, Tabs, type TabItem } from "@endosoflow/ui";
import {
  ChartCard,
  Comparison,
  Freshness,
  KpiCard,
  KpiSection,
  RateComparison,
  TabBody,
} from "./components";
import { RowChart, TimeChart, color, type TimeRow } from "./charts";
import { dayText, daysText, percent } from "./labels";
import { useProcess } from "./queries";
import type { DashboardParams } from "./api";

type View = "sales" | "time";

const views: TabItem<View>[] = [
  { id: "sales", label: "Ventas por tarea" },
  { id: "time", label: "Tiempos" },
];

export function ProcessTab({ params }: { params: DashboardParams }) {
  const query = useProcess(params, true);
  // The two views of the bottleneck card: where the sales are now, and how long each task takes.
  const [view, setView] = useState<View>("sales");
  return (
    <TabBody query={query}>
      {(data) => {
        const k = data.kpis;
        const before = data.previous;

        // The sales in progress, by the task they are on and how that task is going.
        const load = data.tasks.map((t) => ({
          label: `${t.number}. ${t.name} · ${t.active.total}`,
          onTime: t.active.onTime,
          approaching: t.active.approaching,
          overdue: t.active.overdue,
          stalled: t.active.stalled,
        }));
        const hasLoad = data.tasks.some((t) => t.active.total > 0);

        // How long each task waits and works, for the tasks completed in the period.
        const times: TimeRow[] = data.tasks.map((t) => ({
          label: `${t.number}. ${t.name}`,
          wait: t.medianWaitHours ?? 0,
          work: t.medianWorkHours ?? 0,
          waitRaw: t.medianWaitHours,
          workRaw: t.medianWorkHours,
          recommended: t.recommendedHours,
          completed: t.completedInPeriod,
        }));
        const hasTimes = times.some((t) => t.completed > 0);

        // Compliance only exists for the tasks that have a recommended duration.
        const withDeadline = data.tasks.filter(
          (t) => t.recommendedHours !== null,
        );
        const compliance = withDeadline.map((t) => ({
          label: `${t.number}. ${t.name}`,
          early: t.early,
          approaching: t.approaching,
          late: t.late,
        }));
        const hasCompliance = compliance.some(
          (t) => t.early + t.approaching + t.late > 0,
        );
        const withDeadlineDone = k.onTimeTasks + k.lateTasks;

        return (
          <>
            <KpiSection
              title="En el periodo"
              note={`Comparado con el periodo anterior (${dayText(before.period.from)} – ${dayText(before.period.to)})`}
            >
              <KpiCard
                label="Tareas completadas"
                value={k.tasksCompleted}
                info="Tareas completadas en el periodo, de cualquiera de las 13 etapas, con o sin plazo recomendado."
                footer={
                  <Comparison
                    current={k.tasksCompleted}
                    previous={before.tasksCompleted}
                    good="neutral"
                  />
                }
              />
              <KpiCard
                label="Plazos cumplidos"
                value={percent(k.onTimeRate)}
                info="Porcentaje de tareas con plazo recomendado que se completaron antes de su fecha límite, incluidas las que se completaron ya pasado el 80 % del plazo."
                hint={`${k.onTimeTasks} de ${withDeadlineDone} tareas con plazo`}
                footer={
                  <RateComparison
                    current={k.onTimeRate}
                    previous={before.onTimeRate}
                    good="up"
                  />
                }
              />
              <KpiCard
                label="Ciclo completo"
                value={daysText(k.cycleMedianDays)}
                info="Mediana de días desde que se crea una venta hasta que se completa, entre las ventas completadas en el periodo."
                hint={`${k.cycleSampleSize} venta(s) completada(s)`}
                footer={
                  <Comparison
                    current={k.cycleMedianDays}
                    previous={before.cycleMedianDays}
                    good="down"
                    format={daysText}
                  />
                }
              />
              <KpiCard
                label="Reprocesos"
                value={k.reprocesses}
                info="Tareas que se reabrieron o se corrigieron después de completarse, en el periodo. Cada tarea cuenta una sola vez."
                footer={
                  <Comparison
                    current={k.reprocesses}
                    previous={before.reprocesses}
                    good="down"
                  />
                }
              />
            </KpiSection>

            <ChartCard
              title="Cuello de botella"
              subtitle={
                view === "sales"
                  ? "Ventas en curso por tarea actual y cómo va cada una. Hoy."
                  : "Mediana de espera y de trabajo de las tareas completadas en el periodo. La marca negra es el plazo recomendado."
              }
              actions={
                <Tabs
                  items={views}
                  value={view}
                  onChange={setView}
                  label="Vista del cuello de botella"
                  variant="segmented"
                />
              }
              empty={view === "sales" ? !hasLoad : !hasTimes}
              emptyText={
                view === "sales"
                  ? "No hay ventas en curso."
                  : "Aún no se completaron tareas en este periodo."
              }
            >
              {view === "sales" ? (
                <RowChart
                  data={load}
                  stacked
                  labelWidth={250}
                  summary={`Ventas en curso por tarea: ${data.tasks
                    .filter((t) => t.active.total > 0)
                    .map(
                      (t) =>
                        `${t.number}. ${t.name}, ${t.active.total} (${t.active.onTime} en plazo, ${t.active.approaching} por vencer, ${t.active.overdue} con retraso, ${t.active.stalled} sin iniciar)`,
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
              ) : (
                <TimeChart
                  data={times}
                  summary={`Tiempos por tarea, en horas: ${times
                    .filter((t) => t.completed > 0)
                    .map(
                      (t) =>
                        `${t.label}, espera ${t.waitRaw ?? "sin datos"}, trabajo ${t.workRaw ?? "sin datos"}${t.recommended === null ? "" : `, plazo recomendado ${t.recommended}`}, ${t.completed} tareas`,
                    )
                    .join("; ")}`}
                />
              )}
            </ChartCard>

            <div className="dash-grid dash-grid-wide">
              <ChartCard
                title="Cumplimiento de plazos"
                subtitle="Tareas con plazo recomendado, según cuándo se completaron"
                empty={!hasCompliance}
                emptyText="Aún no se completaron tareas con plazo en este periodo."
              >
                <RowChart
                  data={compliance}
                  stacked
                  labelWidth={230}
                  summary={`Cumplimiento de plazos: ${compliance
                    .map(
                      (t) =>
                        `${t.label}, ${t.early} antes del 80 %, ${t.approaching} después del 80 %, ${t.late} con retraso`,
                    )
                    .join("; ")}`}
                  series={[
                    {
                      key: "early",
                      label: "Antes del 80 %",
                      color: color.onTime,
                    },
                    {
                      key: "approaching",
                      label: "Después del 80 %",
                      color: color.approaching,
                    },
                    { key: "late", label: "Con retraso", color: color.overdue },
                  ]}
                />
              </ChartCard>

              <ChartCard
                title="Resumen de plazos"
                subtitle="A tiempo incluye las completadas antes y después del 80 % del plazo"
              >
                <div className="table-scroll">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Tarea</th>
                        <th className="num">A tiempo</th>
                        <th className="num">Con retraso</th>
                        <th className="num">% a tiempo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {withDeadline.map((t) => (
                        <tr key={t.number}>
                          <td>
                            {t.number}. {t.name}
                          </td>
                          <td className="num">{t.early + t.approaching}</td>
                          <td className="num">{t.late}</td>
                          <td className="num">
                            {t.onTimeRate === null ? (
                              "—"
                            ) : (
                              <Badge
                                tone={t.onTimeRate >= 80 ? "done" : "warn"}
                              >
                                {percent(t.onTimeRate)}
                              </Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>Total</th>
                        <td className="num">{k.onTimeTasks}</td>
                        <td className="num">{k.lateTasks}</td>
                        <td className="num">{percent(k.onTimeRate)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </ChartCard>
            </div>
            <Freshness at={data.generatedAt} />
          </>
        );
      }}
    </TabBody>
  );
}
