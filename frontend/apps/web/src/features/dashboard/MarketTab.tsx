import { useState } from "react";
import { Menu, formatMoneyText } from "@endosoflow/ui";
import {
  ChartCard,
  Comparison,
  Freshness,
  KpiCard,
  KpiSection,
  TabBody,
} from "./components";
import { RowChart, ShareChart, color } from "./charts";
import { dayText } from "./labels";
import { useMarket } from "./queries";
import { categoryLabels, type VehicleCategory } from "../catalog/labels";
import { customerTypeLabels, type CustomerType } from "../customers/labels";
import { cancelLabels, temperatureLabels } from "../sales/labels";
import type { DashboardParams, MixItem } from "./api";

const mixSeries = [
  { key: "active", label: "En curso", color: color.active },
  { key: "completed", label: "Completadas", color: color.completed },
  { key: "cancelled", label: "Canceladas", color: color.cancelled },
];

/** The temperatures use the same tones as their badges: hot is red, warm amber and cold gray. */
const temperatureColors = {
  hot: color.cancelled,
  warm: color.warn,
  cold: color.neutral,
};

/** What the main chart can break the sales down by. One panel, one menu, like the advisors tab. */
type View = "models" | "versions" | "colors" | "categories";

const views: Record<View, { menu: string; title: string; subtitle: string }> = {
  models: {
    menu: "Modelos",
    title: "Modelos más vendidos",
    subtitle: "Los 8 con más ventas creadas",
  },
  versions: {
    menu: "Versiones",
    title: "Versiones más vendidas",
    subtitle: "Las 8 con más ventas creadas",
  },
  colors: {
    menu: "Colores",
    title: "Colores más pedidos",
    subtitle: "Los 8 con más ventas creadas",
  },
  categories: {
    menu: "Categorías",
    title: "Categorías más vendidas",
    subtitle:
      "Una venta cuenta en cada categoría de su modelo, por eso las barras pueden sumar más que las ventas",
  },
};

const viewOrder: View[] = ["models", "versions", "colors", "categories"];

function MixChart({
  title,
  items,
  label = (item) => item.label,
}: {
  title: string;
  items: MixItem[];
  label?: (item: MixItem) => string;
}) {
  const data = items.map((item) => ({
    label: label(item),
    active: item.active,
    completed: item.completed,
    cancelled: item.cancelled,
  }));
  return (
    <RowChart
      data={data}
      stacked
      labelWidth={190}
      summary={`${title}: ${items
        .map((i) => `${label(i)}, ${i.total} ventas`)
        .join("; ")}`}
      series={mixSeries}
    />
  );
}

export function MarketTab({ params }: { params: DashboardParams }) {
  const query = useMarket(params, true);
  const [view, setView] = useState<View>("models");
  return (
    <TabBody query={query}>
      {(data) => {
        const items: Record<View, MixItem[]> = {
          models: data.models,
          versions: data.versions,
          colors: data.colors,
          categories: data.categories,
        };
        const temperatures = data.temperatures.map((t) => ({
          name: temperatureLabels[t.temperature],
          value: t.total,
          color: temperatureColors[t.temperature],
        }));
        const byCategory = data.cancellations.byCategory.map((c) => ({
          label: cancelLabels[c.category],
          count: c.count,
          amount: c.amount,
        }));
        const byTask = data.cancellations.byTask.map((c) => ({
          label: `${c.number}. ${c.name}`,
          count: c.count,
          amount: c.amount,
        }));
        // Under "Ventas", the value of what was lost: the quoted price of the cancelled sales.
        const cancelledAmount = [
          {
            label: "Monto",
            value: (row: Record<string, string | number | null>) =>
              formatMoneyText(String(row.amount ?? "0")),
          },
        ];
        const created = temperatures.reduce((n, t) => n + t.value, 0);
        const before = data.previous;
        const cards = [
          {
            label: "Modelos",
            now: data.distinct.models,
            was: before.distinct.models,
            info: "Cuántos modelos distintos tuvieron ventas creadas en el periodo, sea cual sea su estado hoy.",
          },
          {
            label: "Versiones",
            now: data.distinct.versions,
            was: before.distinct.versions,
            info: "Cuántas versiones distintas tuvieron ventas creadas en el periodo, sea cual sea su estado hoy.",
          },
          {
            label: "Colores",
            now: data.distinct.colors,
            was: before.distinct.colors,
            info: "Cuántos colores distintos tuvieron ventas creadas en el periodo, sea cual sea su estado hoy. No se distingue entre mayúsculas y minúsculas.",
          },
          {
            label: "Clientes",
            now: data.distinct.customers,
            was: before.distinct.customers,
            info: "Cuántos clientes distintos tuvieron ventas creadas en el periodo, sea cual sea su estado hoy.",
          },
        ];
        return (
          <>
            <KpiSection
              title="En el periodo"
              note={`Comparado con el periodo anterior (${dayText(before.period.from)} – ${dayText(before.period.to)})`}
            >
              {cards.map((c) => (
                <KpiCard
                  key={c.label}
                  label={c.label}
                  value={c.now}
                  info={c.info}
                  footer={
                    <Comparison
                      current={c.now}
                      previous={c.was}
                      good="neutral"
                    />
                  }
                />
              ))}
            </KpiSection>

            <ChartCard
              title={views[view].title}
              subtitle={views[view].subtitle}
              empty={items[view].length === 0}
              emptyText="No se crearon ventas en este periodo."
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
              <MixChart
                title={views[view].title}
                items={items[view]}
                label={
                  view === "categories"
                    ? (item) =>
                        categoryLabels[item.key as VehicleCategory] ??
                        item.label
                    : undefined
                }
              />
            </ChartCard>

            <div className="dash-grid">
              <ChartCard
                title="Tipo de cliente"
                subtitle="Ventas creadas en el periodo"
                empty={data.customerTypes.length === 0}
                emptyText="No se crearon ventas en este periodo."
              >
                <MixChart
                  title="Tipo de cliente"
                  items={data.customerTypes}
                  label={(item) =>
                    customerTypeLabels[item.key as CustomerType] ?? item.label
                  }
                />
              </ChartCard>
              <ChartCard
                title="Temperatura"
                subtitle="Ventas creadas en el periodo"
                empty={created === 0}
                emptyText="No se crearon ventas en este periodo."
              >
                <ShareChart
                  data={temperatures}
                  summary={`Ventas creadas por temperatura: ${temperatures
                    .map((t) => `${t.name}, ${t.value}`)
                    .join("; ")}`}
                />
              </ChartCard>
            </div>

            <div className="dash-grid">
              <ChartCard
                title="Cancelaciones por motivo"
                subtitle="Ventas canceladas en el periodo"
                empty={byCategory.length === 0}
                emptyText="No hubo cancelaciones en este periodo."
              >
                <RowChart
                  data={byCategory}
                  labelWidth={210}
                  extra={cancelledAmount}
                  summary={`Cancelaciones por motivo: ${byCategory.map((c) => `${c.label}, ${c.count} (${formatMoneyText(c.amount)})`).join("; ")}`}
                  series={[
                    { key: "count", label: "Ventas", color: color.cancelled },
                  ]}
                />
              </ChartCard>
              <ChartCard
                title="Cancelaciones por tarea"
                subtitle="La tarea en la que estaba la venta al cancelarse"
                empty={byTask.length === 0}
                emptyText="No hubo cancelaciones en este periodo."
              >
                <RowChart
                  data={byTask}
                  labelWidth={210}
                  extra={cancelledAmount}
                  summary={`Cancelaciones por tarea: ${byTask.map((c) => `${c.label}, ${c.count} (${formatMoneyText(c.amount)})`).join("; ")}`}
                  series={[
                    { key: "count", label: "Ventas", color: color.cancelled },
                  ]}
                />
              </ChartCard>
            </div>
            <Freshness at={data.generatedAt} />
          </>
        );
      }}
    </TabBody>
  );
}
