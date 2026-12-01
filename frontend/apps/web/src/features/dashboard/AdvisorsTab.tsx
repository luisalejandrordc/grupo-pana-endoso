import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, InitialsTile, Menu, formatMoneyText } from "@endosoflow/ui";
import { ChartCard, Freshness, TabBody } from "./components";
import { RowChart, color } from "./charts";
import { daysText, percent } from "./labels";
import { useAdvisorTable } from "./queries";
import type { AdvisorRow, DashboardParams } from "./api";

/** What the advisors chart can show. One panel, one menu: the three views share the same rows and shape. */
type View = "active" | "closed" | "cycle";

const views: Record<View, { menu: string; subtitle: string }> = {
  active: {
    menu: "Ventas en curso",
    subtitle: "Según cómo va la tarea actual de cada venta. Hoy.",
  },
  closed: {
    menu: "Completadas y canceladas",
    subtitle: "En el periodo",
  },
  cycle: {
    menu: "Ciclo y comisión",
    subtitle: "Ventas completadas en el periodo",
  },
};

const viewOrder: View[] = ["active", "closed", "cycle"];

const money = (value: unknown) => formatMoneyText(String(value ?? ""));
const days = (value: unknown) =>
  typeof value === "number" ? daysText(value) : "—";
const compactMoney = (value: unknown) =>
  typeof value === "number"
    ? `US$ ${value.toLocaleString("es-PE", { notation: "compact", maximumFractionDigits: 1 })}`
    : "";
const compactDays = (value: unknown) =>
  typeof value === "number"
    ? `${value.toLocaleString("es-PE", { maximumFractionDigits: 1 })} d`
    : "";

function AdvisorsChart({ items }: { items: AdvisorRow[] }) {
  const [view, setView] = useState<View>("active");

  const active = items.map((a) => ({
    label: a.name,
    onTime: a.activeOnTime,
    approaching: a.activeApproaching,
    overdue: a.activeOverdue,
    stalled: a.activeStalled,
  }));
  const closed = items.map((a) => ({
    label: a.name,
    completed: a.completedInPeriod,
    cancelled: a.cancelledInPeriod,
  }));
  const cycle = items.map((a) => ({
    label: a.name,
    days: a.medianCycleDays,
  }));
  const commission = items.map((a) => ({
    label: a.name,
    commission: Number(a.commission),
  }));

  const empty =
    view === "active"
      ? items.every((a) => a.activeSales === 0)
      : view === "closed"
        ? items.every((a) => a.completedInPeriod + a.cancelledInPeriod === 0)
        : items.every((a) => a.completedInPeriod === 0);
  const emptyText =
    view === "active"
      ? "Ningún asesor tiene ventas en curso."
      : view === "closed"
        ? "Ningún asesor completó ni canceló ventas en este periodo."
        : "Ningún asesor completó ventas en este periodo.";

  return (
    <ChartCard
      title="Ventas por asesor"
      subtitle={views[view].subtitle}
      empty={empty}
      emptyText={emptyText}
      actions={
        <Menu
          label="Cambiar lo que muestra el gráfico"
          items={viewOrder.map((id) => ({
            label: views[id].menu,
            onSelect: () => setView(id),
          }))}
        >
          {views[view].menu}
        </Menu>
      }
    >
      {view === "active" && (
        <RowChart
          data={active}
          stacked
          labelWidth={170}
          summary={`Ventas en curso por asesor: ${active
            .map(
              (a) =>
                `${a.label}, ${a.onTime} en plazo, ${a.approaching} por vencer, ${a.overdue} con retraso, ${a.stalled} sin iniciar`,
            )
            .join("; ")}`}
          series={[
            { key: "onTime", label: "En plazo", color: color.onTime },
            {
              key: "approaching",
              label: "Por vencer",
              color: color.approaching,
            },
            { key: "overdue", label: "Con retraso", color: color.overdue },
            { key: "stalled", label: "Sin iniciar", color: color.notStarted },
          ]}
        />
      )}
      {view === "closed" && (
        <RowChart
          data={closed}
          stacked
          labelWidth={170}
          summary={`Ventas por asesor: ${closed
            .map(
              (a) =>
                `${a.label}, ${a.completed} completadas, ${a.cancelled} canceladas`,
            )
            .join("; ")}`}
          series={[
            { key: "completed", label: "Completadas", color: color.completed },
            { key: "cancelled", label: "Canceladas", color: color.cancelled },
          ]}
        />
      )}
      {view === "cycle" && (
        <div className="chart-pair">
          <div>
            <h3>Ciclo (mediana, en días)</h3>
            <RowChart
              data={cycle}
              labelWidth={150}
              allowDecimals
              format={days}
              tickFormat={compactDays}
              summary={`Ciclo mediano por asesor: ${cycle
                .map((a) => `${a.label}, ${days(a.days)}`)
                .join("; ")}`}
              series={[{ key: "days", label: "Ciclo", color: color.created }]}
            />
          </div>
          <div>
            <h3>Comisión total</h3>
            <RowChart
              data={commission}
              labelWidth={150}
              format={money}
              tickFormat={compactMoney}
              summary={`Comisión total por asesor: ${commission
                .map((a) => `${a.label}, ${money(a.commission)}`)
                .join("; ")}`}
              series={[
                {
                  key: "commission",
                  label: "Comisión",
                  color: color.completed,
                },
              ]}
            />
          </div>
        </div>
      )}
    </ChartCard>
  );
}

export function AdvisorsTab({ params }: { params: DashboardParams }) {
  const query = useAdvisorTable(params, true);
  return (
    <TabBody query={query}>
      {(data) => (
        <>
          <AdvisorsChart items={data.items} />

          <ChartCard
            title="El equipo, lado a lado"
            subtitle="Cada fila abre las ventas de ese asesor"
            empty={data.items.length === 0}
            emptyText="Ningún asesor tiene ventas con estos filtros."
          >
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Asesor</th>
                    <th className="num">En curso</th>
                    <th className="num">Creadas</th>
                    <th className="num">Completadas</th>
                    <th className="num">Canceladas</th>
                    <th className="num">Cierre</th>
                    <th className="num">Ciclo</th>
                    <th className="num">Con retraso</th>
                    <th
                      className="num"
                      title="Tareas completadas en el periodo"
                    >
                      Tareas completadas
                    </th>
                    <th
                      className="num"
                      title="Tareas completadas después de su plazo"
                    >
                      Tareas con retraso
                    </th>
                    <th
                      className="num"
                      title="Porcentaje de tareas completadas dentro de su plazo, entre las que tienen duración recomendada"
                    >
                      Tareas a tiempo
                    </th>
                    <th className="num">Valor en curso</th>
                    <th
                      className="num"
                      title="Suma del precio final cotizado de las ventas completadas en el periodo"
                    >
                      Valor completado
                    </th>
                    <th className="num">Comisión</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((a) => (
                    <tr key={a.advisorId}>
                      <td>
                        <Link
                          className="entity-cell"
                          to={`/sales?advisor=${a.advisorId}&state=all`}
                        >
                          <InitialsTile name={a.name} />
                          <span>
                            {a.name}
                            {!a.isActive && <Badge plain>Inactivo</Badge>}
                          </span>
                        </Link>
                      </td>
                      <td className="num">{a.activeSales}</td>
                      <td className="num">{a.createdInPeriod}</td>
                      <td className="num">{a.completedInPeriod}</td>
                      <td className="num">{a.cancelledInPeriod}</td>
                      <td className="num">{percent(a.closingRate)}</td>
                      <td className="num">{daysText(a.medianCycleDays)}</td>
                      <td className="num">
                        {a.overdueTasks > 0 ? (
                          <Badge tone="late">{a.overdueTasks}</Badge>
                        ) : (
                          0
                        )}
                      </td>
                      <td className="num">{a.tasksCompleted}</td>
                      <td className="num">
                        {a.tasksCompletedLate > 0 ? (
                          <Badge tone="late">{a.tasksCompletedLate}</Badge>
                        ) : (
                          0
                        )}
                      </td>
                      <td className="num">{percent(a.tasksOnTimeRate)}</td>
                      <td className="num">
                        {formatMoneyText(a.pipelineValue)}
                      </td>
                      <td className="num">
                        {formatMoneyText(a.completedValue)}
                      </td>
                      <td className="num">{formatMoneyText(a.commission)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
          <Freshness at={data.generatedAt} />
        </>
      )}
    </TabBody>
  );
}
