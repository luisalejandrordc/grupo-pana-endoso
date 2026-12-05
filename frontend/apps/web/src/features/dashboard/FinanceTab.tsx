import { useState } from "react";
import { Badge, Menu, formatMoney, formatMoneyText } from "@endosoflow/ui";
import {
  ChartCard,
  Comparison,
  Freshness,
  KpiCard,
  KpiSection,
  RateComparison,
  TabBody,
} from "./components";
import { ColumnChart, color } from "./charts";
import {
  bucketLabel,
  bucketTitle,
  dayText,
  invoiceLabels,
  percent,
  trendUnitNames,
} from "./labels";
import { useFinance } from "./queries";
import type { DashboardFinance, DashboardParams } from "./api";

const usd = (v: unknown) => `$${Number(v).toLocaleString("es-PE")}`;
const amount = (text: string) => Number(text);

/** Money on a card: whole dollars, so it fits the width. */
const whole = (value: number) => formatMoney(value);
/** The same in a hint, where it reads "USD 1,234". */
const usdText = (value: number) =>
  `USD ${Math.round(value).toLocaleString("es-PE")}`;
/** A total over a count, or nothing when there is nothing to divide by. */
const average = (total: number, count: number) =>
  count > 0 ? total / count : null;
/** "1 venta activa", "3 ventas activas". */
const sales = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);
/** A share as a percentage, or nothing when there is no whole to take it of. */
const rate = (part: number, total: number) =>
  total > 0 ? Math.round((part / total) * 1000) / 10 : null;

type MoneyView = "cash" | "invoices";

const moneyViews: Record<MoneyView, string> = {
  cash: "Cobrado y pagado a Toyota",
  invoices: "Facturación de Grupo Pana",
};

const moneyViewOrder: MoneyView[] = ["cash", "invoices"];

/**
 * The money over time, with the same day, week or month buckets as the evolution of the summary tab. One panel
 * and a menu: the cash that came in and went out, and what Grupo Pana invoiced, share the same time axis.
 */
function MoneyEvolution({ data }: { data: DashboardFinance }) {
  const [view, setView] = useState<MoneyView>("cash");
  const unit = data.trendUnit;
  const noun = trendUnitNames[unit].noun;
  const trend = data.trend.map((p) => ({
    label: bucketLabel(p.start, unit),
    title: bucketTitle(p.start, unit),
    moneyIn: amount(p.moneyIn),
    moneyOut: amount(p.moneyOut),
    net: amount(p.moneyIn) - amount(p.moneyOut),
    commission: amount(p.invoicedCommission),
    accessories: amount(p.invoicedAccessories),
    release: amount(p.invoicedRelease),
  }));
  const hasCash = trend.some((p) => p.moneyIn + p.moneyOut > 0);
  const hasInvoices = trend.some(
    (p) => p.commission + p.accessories + p.release > 0,
  );
  const common = {
    data: trend,
    xKey: "label",
    titleKey: "title",
    xInterval: unit === "day" ? ("preserveStartEnd" as const) : 0,
    format: usd,
  };
  return (
    <ChartCard
      title={`Evolución ${trendUnitNames[unit].adjective}`}
      subtitle={
        view === "cash"
          ? `Cobrado y pagado a Toyota según la fecha del pago, y su diferencia, por ${noun}`
          : `Facturas de comisión, accesorios y trámite de liberación según la fecha de la factura, por ${noun}`
      }
      empty={view === "cash" ? !hasCash : !hasInvoices}
      emptyText={
        view === "cash"
          ? "No hubo pagos en este periodo."
          : "No hubo facturas en este periodo."
      }
      actions={
        <Menu
          label="Cambiar lo que muestra el gráfico"
          items={moneyViewOrder.map((id) => ({
            label: moneyViews[id],
            onSelect: () => setView(id),
          }))}
        >
          {moneyViews[view]}
        </Menu>
      }
    >
      {view === "cash" ? (
        <ColumnChart
          {...common}
          summary={`Dinero por ${noun}: ${trend
            .map(
              (p) =>
                `${p.title}, cobrado ${p.moneyIn}, pagado a Toyota ${p.moneyOut}, diferencia ${p.net}`,
            )
            .join("; ")}`}
          series={[
            { key: "moneyIn", label: "Cobrado", color: color.created },
            {
              key: "moneyOut",
              label: "Pagado a Toyota",
              color: color.neutral,
            },
          ]}
          lines={[{ key: "net", label: "Diferencia", color: color.completed }]}
        />
      ) : (
        <ColumnChart
          {...common}
          stacked
          summary={`Facturación por ${noun}: ${trend
            .map(
              (p) =>
                `${p.title}, comisión ${p.commission}, accesorios ${p.accessories}, trámite de liberación ${p.release}`,
            )
            .join("; ")}`}
          series={[
            { key: "commission", label: "Comisión", color: color.completed },
            { key: "accessories", label: "Accesorios", color: color.created },
            {
              key: "release",
              label: "Trámite de liberación",
              color: color.neutral,
            },
          ]}
        />
      )}
    </ChartCard>
  );
}

/** One part of a bar: as wide as its share, with the exact figures on hover or focus. */
function FlowSegment({
  label,
  value,
  share,
  tone,
  text,
  lines,
}: {
  label: string;
  value: number;
  /** Its share of the bar, which sets its width. */
  share: number;
  tone: string;
  /** What the part shows inside the bar: its percentage. */
  text: string;
  /** What the tooltip adds below the exact value. */
  lines: string[];
}) {
  return (
    <div
      className={`flow-seg is-${tone}`}
      style={{ flex: `${Math.max(share, 1.5)} 1 0%` }}
      tabIndex={0}
    >
      <span className="flow-seg-text">{text}</span>
      <span role="tooltip" className="flow-tip">
        <strong>{label}</strong>
        <span>{formatMoneyText(String(value))}</span>
        {lines.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </span>
    </div>
  );
}

/** What a part of a bar is, told outside the bar where there is room: a swatch, its name, its value and its share. */
function FlowItem({
  label,
  value,
  share,
  tone,
}: {
  label: string;
  value: number;
  share: string;
  tone: string;
}) {
  return (
    <div className="flow-item">
      <span className={`flow-swatch is-${tone}`} aria-hidden="true" />
      <span className="flow-item-text">
        <span className="flow-item-label">{label}</span>
        <strong className="flow-item-value">{whole(value)}</strong>
        <span className="flow-item-share">{share}</span>
      </span>
    </div>
  );
}

/**
 * The sales completed in the period as a flow: the quoted value splits into what goes to Toyota and the income of
 * Grupo Pana, and that income, widened to the full row, splits into what it is made of. Widths follow the shares.
 */
function CompletedSales({ data }: { data: DashboardFinance }) {
  const { completed } = data;
  const quoted = amount(completed.quotedValue);
  const toyota = amount(completed.toyotaAmount);
  const income = quoted - toyota;
  const parts = [
    {
      label: "Comisión total",
      value: amount(completed.commission),
      tone: "part-1",
    },
    {
      label: "Accesorios",
      value: amount(completed.accessories),
      tone: "part-2",
    },
    {
      label: "Trámite de liberación",
      value: amount(completed.releaseProcessing),
      tone: "part-3",
    },
  ];
  const partsTotal = sum(parts.map((p) => p.value));
  const of = (part: number, total: number) =>
    total > 0 ? percent(Math.round((part / total) * 1000) / 10) : "—";
  const toyotaShare = quoted > 0 ? (toyota / quoted) * 100 : 0;
  const incomeShare = quoted > 0 ? (income / quoted) * 100 : 0;
  return (
    <ChartCard
      title="Ventas completadas"
      subtitle={`${sales(completed.sales, "venta", "ventas")} en el periodo`}
      empty={completed.sales === 0}
      emptyText="No se completaron ventas en este periodo."
    >
      <div className="flow">
        <div className="flow-head">
          <div className="flow-total">
            <span className="flow-total-label">Valor cotizado</span>
            <strong className="flow-total-value">{whole(quoted)}</strong>
          </div>
        </div>

        <div
          className="flow-bar"
          role="img"
          aria-label={`Valor cotizado ${formatMoneyText(String(quoted))}: monto final a Toyota ${formatMoneyText(String(toyota))} (${of(toyota, quoted)}) e ingreso total ${formatMoneyText(String(income))} (${of(income, quoted)})`}
        >
          <FlowSegment
            label="Monto final a Toyota"
            value={toyota}
            share={toyotaShare}
            tone="toyota"
            text={of(toyota, quoted)}
            lines={[`${of(toyota, quoted)} del valor cotizado`]}
          />
          <FlowSegment
            label="Ingreso total"
            value={income}
            share={incomeShare}
            tone="income"
            text={of(income, quoted)}
            lines={[`${of(income, quoted)} del valor cotizado`]}
          />
        </div>
        <div className="flow-items is-two">
          <FlowItem
            label="Monto final a Toyota"
            value={toyota}
            share={`${of(toyota, quoted)} del valor cotizado`}
            tone="toyota"
          />
          <FlowItem
            label="Ingreso total"
            value={income}
            share={`${of(income, quoted)} del valor cotizado`}
            tone="income"
          />
        </div>

        {income > 0 && (
          <>
            <br />
            <h3 className="flow-title">Composición del ingreso</h3>
            <div className="flow-bar">
              {parts.map((p) => (
                <FlowSegment
                  key={p.label}
                  label={p.label}
                  value={p.value}
                  share={partsTotal > 0 ? (p.value / partsTotal) * 100 : 0}
                  tone={p.tone}
                  text={of(p.value, income)}
                  lines={[
                    `${of(p.value, income)} del ingreso total`,
                    `${of(p.value, quoted)} del valor cotizado`,
                  ]}
                />
              ))}
            </div>
            <div className="flow-items is-three">
              {parts.map((p) => (
                <FlowItem
                  key={p.label}
                  label={p.label}
                  value={p.value}
                  share={`${of(p.value, income)} del ingreso`}
                  tone={p.tone}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </ChartCard>
  );
}

/**
 * The invoices of the period by kind: how many, their total, mean and spread, and how many differ from the
 * expected amount together with how far they are.
 */
function InvoicesTable({ data }: { data: DashboardFinance }) {
  return (
    <ChartCard
      title="Facturas del periodo"
      subtitle="Según la fecha de la factura y con la facturación completada"
    >
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Factura</th>
              <th className="num">Cantidad</th>
              <th className="num">Monto total</th>
              <th className="num">Promedio</th>
              <th
                className="num"
                title="Cuánto se alejan los montos de su promedio, tomando las facturas del periodo como el total"
              >
                Desviación estándar
              </th>
              <th
                className="num"
                title="Facturas cuyo monto difiere del esperado, y la suma de esas diferencias sin signo"
              >
                Con diferencia
              </th>
            </tr>
          </thead>
          <tbody>
            {data.invoices.map((i) => {
              const mean = average(amount(i.amount), i.count);
              return (
                <tr key={i.kind}>
                  <td>{invoiceLabels[i.kind] ?? i.kind}</td>
                  <td className="num">{i.count}</td>
                  <td className="num">{formatMoneyText(i.amount)}</td>
                  <td className="num">
                    {mean === null ? "—" : formatMoneyText(String(mean))}
                  </td>
                  <td className="num">
                    {i.count === 0 ? "—" : formatMoneyText(i.stdDev)}
                  </td>
                  <td className="num">
                    {i.mismatches > 0 ? (
                      <Badge tone="warn">
                        {i.mismatches} · {formatMoneyText(i.mismatchAmount)}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </ChartCard>
  );
}

export function FinanceTab({ params }: { params: DashboardParams }) {
  const query = useFinance(params, true);
  return (
    <TabBody query={query}>
      {(data) => {
        const { pipeline, completed, cash } = data;
        const before = data.previous;

        // Today: positions to act on.
        const finalCommission = amount(pipeline.finalCommission);
        const provisionalCommission = amount(pipeline.provisionalCommission);

        // The period: flows, each compared with the period before.
        const sold = amount(completed.quotedValue);
        const soldBefore = amount(before.completed.quotedValue);
        const lost = amount(data.cancelled.quotedValue);
        const lostBefore = amount(before.cancelled.quotedValue);
        const closing = rate(sold, sold + lost);
        const closingBefore = rate(soldBefore, soldBefore + lostBefore);
        const ticket = average(sold, completed.sales);
        const commission = amount(completed.commission);
        const meanCommission = average(commission, completed.sales);
        const commissionBefore = amount(before.completed.commission);
        // What Grupo Pana invoiced is its three own kinds: the Toyota invoice is not income for the company.
        const own = (i: { kind: string }) => i.kind !== "toyota";
        const invoiced = sum(
          data.invoices.filter(own).map((i) => amount(i.amount)),
        );
        const invoicedBefore = sum(
          before.invoices.filter(own).map((i) => amount(i.amount)),
        );
        const net = amount(cash.net);
        const variance = amount(completed.commissionVariance);
        const varianceBefore = amount(before.completed.commissionVariance);
        const differences =
          cash.paymentMismatches + sum(data.invoices.map((i) => i.mismatches));
        const differencesBefore =
          before.cash.paymentMismatches +
          sum(before.invoices.map((i) => i.mismatches));
        const differenceAmount =
          amount(cash.mismatchAmount) +
          sum(data.invoices.map((i) => amount(i.mismatchAmount)));
        return (
          <>
            <KpiSection title="Hoy">
              <KpiCard
                label="Valor en curso"
                value={whole(amount(pipeline.quotedValue))}
                hint={sales(pipeline.sales, "venta activa", "ventas activas")}
              />
              <KpiCard
                label="Por cobrar"
                value={whole(amount(pipeline.awaitingPaymentValue))}
                tone={pipeline.awaitingPaymentSales > 0 ? "warn" : "neutral"}
                hint={sales(
                  pipeline.awaitingPaymentSales,
                  "venta esperando el pago",
                  "ventas esperando el pago",
                )}
                info="Valor cotizado de las ventas activas cuyo pago del cliente aún no se completó."
              />
              <KpiCard
                label="Por pagar a Toyota"
                value={whole(amount(pipeline.toyotaDueValue))}
                hint={sales(
                  pipeline.toyotaDueSales,
                  "venta ya cobrada",
                  "ventas ya cobradas",
                )}
                info="Monto final a Toyota de las ventas activas que el cliente ya pagó y que todavía no se pagaron a Toyota."
              />
              <KpiCard
                label="Comisión esperada"
                value={whole(finalCommission + provisionalCommission)}
                hint={`${usdText(finalCommission)} final · ${usdText(provisionalCommission)} provisional`}
                info="Comisión de las ventas activas: la final si la liquidación ya se completó y la inicial (provisional) si todavía no."
              />
            </KpiSection>

            <KpiSection
              title="En el periodo"
              note={`Comparado con el periodo anterior (${dayText(before.period.from)} – ${dayText(before.period.to)})`}
            >
              {/* Row 1: how much was sold and lost */}
              <KpiCard
                label="Valor de ventas completadas"
                value={whole(sold)}
                tone="done"
                footer={
                  <Comparison
                    current={sold}
                    previous={soldBefore}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Ticket promedio"
                value={ticket === null ? "—" : whole(ticket)}
                info="Valor cotizado de las ventas completadas en el periodo dividido entre el número de ventas completadas."
                footer={
                  <Comparison
                    current={ticket}
                    previous={average(soldBefore, before.completed.sales)}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Valor perdido por cancelaciones"
                value={whole(lost)}
                tone={lost > 0 ? "late" : "neutral"}
                info="Valor cotizado de las ventas canceladas en el periodo. Las que se cancelaron antes de la cotización no suman valor."
                footer={
                  <Comparison
                    current={lost}
                    previous={lostBefore}
                    good="down"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Cierre en valor"
                value={percent(closing)}
                info="Valor completado dividido entre el valor completado más el valor perdido. Cambia en puntos porcentuales respecto del periodo anterior."
                footer={
                  <RateComparison
                    current={closing}
                    previous={closingBefore}
                    good="up"
                  />
                }
              />

              {/* Row 2: how the money moved */}
              <KpiCard
                label="Cobrado"
                value={whole(amount(cash.moneyIn))}
                tone="done"
                footer={
                  <Comparison
                    current={amount(cash.moneyIn)}
                    previous={amount(before.cash.moneyIn)}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Pagado a Toyota"
                value={whole(amount(cash.moneyOut))}
                footer={
                  <Comparison
                    current={amount(cash.moneyOut)}
                    previous={amount(before.cash.moneyOut)}
                    good="neutral"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Flujo neto"
                value={whole(net)}
                tone={net < 0 ? "warn" : "done"}
                footer={
                  <Comparison
                    current={net}
                    previous={amount(before.cash.net)}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Facturado"
                value={whole(invoiced)}
                info="Suma de las facturas que emitió Grupo Pana en el periodo: comisión, accesorios y trámite de liberación. La factura de Toyota no se incluye porque no es un ingreso de Grupo Pana."
                footer={
                  <Comparison
                    current={invoiced}
                    previous={invoicedBefore}
                    good="up"
                    format={whole}
                  />
                }
              />

              {/* Row 3: what it left and what drifted */}
              <KpiCard
                label="Comisión final"
                value={whole(commission)}
                tone="done"
                hint={
                  sold > 0
                    ? `${percent(Math.round((commission / sold) * 1000) / 10)} del precio cotizado`
                    : undefined
                }
                footer={
                  <Comparison
                    current={commission}
                    previous={commissionBefore}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Comisión promedio"
                value={meanCommission === null ? "—" : whole(meanCommission)}
                footer={
                  <Comparison
                    current={meanCommission}
                    previous={average(commissionBefore, before.completed.sales)}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Variación de comisión"
                value={whole(variance)}
                tone={variance < 0 ? "warn" : "neutral"}
                hint={sales(
                  completed.commissionVariationSales,
                  "venta con variación",
                  "ventas con variación",
                )}
                info="Comisión final menos comisión inicial de las ventas completadas en el periodo. Es negativa cuando la liquidación bajó la comisión. Abajo se cuenta en cuántas ventas la comisión final fue distinta de la inicial."
                footer={
                  <Comparison
                    current={variance}
                    previous={varianceBefore}
                    good="up"
                    format={whole}
                  />
                }
              />
              <KpiCard
                label="Diferencias de monto"
                value={differences}
                tone={differences > 0 ? "warn" : "neutral"}
                hint={`Diferencia total ${usdText(differenceAmount)}`}
                info="Pagos y facturas del periodo cuyo monto difiere del esperado. La diferencia total suma cada diferencia sin signo, para que un exceso y un faltante no se compensen."
                footer={
                  <Comparison
                    current={differences}
                    previous={differencesBefore}
                    good="down"
                  />
                }
              />
            </KpiSection>

            <MoneyEvolution data={data} />
            <CompletedSales data={data} />
            <InvoicesTable data={data} />
            <Freshness at={data.generatedAt} />
          </>
        );
      }}
    </TabBody>
  );
}
