import { Badge, Callout, formatMoney, formatMoneyText } from "@endosoflow/ui";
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
import { dayText, invoiceLabels, monthLabel, percent } from "./labels";
import { useFinance } from "./queries";
import type { DashboardParams } from "./api";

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

export function FinanceTab({ params }: { params: DashboardParams }) {
  const query = useFinance(params, true);
  return (
    <TabBody query={query}>
      {(data) => {
        const { pipeline, completed, cash } = data;
        const monthly = data.monthly.map((m) => ({
          label: monthLabel(m.month),
          moneyIn: amount(m.moneyIn),
          moneyOut: amount(m.moneyOut),
          commission: amount(m.commission),
        }));
        const hasMonthly = monthly.some(
          (m) => m.moneyIn + m.moneyOut + m.commission > 0,
        );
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
        const invoiced = sum(data.invoices.map((i) => amount(i.amount)));
        const invoicedBefore = sum(
          before.invoices.map((i) => amount(i.amount)),
        );
        const net = amount(cash.net);
        const variance = amount(completed.commissionVariance);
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
            <Callout tone="quiet" icon="info">
              Son montos registrados en las tareas ya completadas, no ingresos
              contables. Un monto solo cuenta cuando la tarea que lo confirma
              está completada.
            </Callout>

            <KpiSection title="Hoy">
              <KpiCard
                label="Valor en curso"
                value={whole(amount(pipeline.quotedValue))}
                hint={sales(pipeline.sales, "venta activa", "ventas activas")}
              />
              <KpiCard
                label="Por cobrar"
                value={whole(amount(pipeline.awaitingPaymentValue))}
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
                tone={net < 0 ? "warn" : "neutral"}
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
                info="Comisión final menos comisión inicial de las ventas completadas en el periodo. Es negativa cuando la liquidación bajó la comisión."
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

            <ChartCard
              title="Dinero y comisión por mes"
              subtitle="Cobrado y pagado según la fecha del pago; comisión según el mes en que se completó la venta"
              empty={!hasMonthly}
            >
              <ColumnChart
                data={monthly}
                xKey="label"
                format={usd}
                summary={`Dinero por mes: ${monthly
                  .map(
                    (m) =>
                      `${m.label}, cobrado ${m.moneyIn}, pagado ${m.moneyOut}, comisión ${m.commission}`,
                  )
                  .join("; ")}`}
                series={[
                  { key: "moneyIn", label: "Cobrado", color: color.created },
                  {
                    key: "moneyOut",
                    label: "Pagado a Toyota",
                    color: color.neutral,
                  },
                  {
                    key: "commission",
                    label: "Comisión",
                    color: color.completed,
                  },
                ]}
              />
            </ChartCard>

            <div className="dash-grid">
              <ChartCard
                title="Ventas completadas"
                subtitle={`${completed.sales} venta(s) en el periodo`}
                empty={completed.sales === 0}
                emptyText="No se completaron ventas en este periodo."
              >
                <dl className="dash-defs">
                  <dt>Valor cotizado</dt>
                  <dd>{formatMoneyText(completed.quotedValue)}</dd>
                  <dt>Comisión</dt>
                  <dd>{formatMoneyText(completed.commission)}</dd>
                  <dt>Comisión promedio por venta</dt>
                  <dd>{formatMoneyText(completed.averageCommission)}</dd>
                  <dt>Accesorios</dt>
                  <dd>{formatMoneyText(completed.accessories)}</dd>
                  <dt>Trámite de liberación</dt>
                  <dd>{formatMoneyText(completed.releaseProcessing)}</dd>
                  <dt>Monto final a Toyota</dt>
                  <dd>{formatMoneyText(completed.toyotaAmount)}</dd>
                </dl>
              </ChartCard>
              <ChartCard
                title="Facturas del periodo"
                subtitle="Según la fecha de la factura, con la facturación completada"
              >
                <div className="table-scroll">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Factura</th>
                        <th className="num">Cantidad</th>
                        <th className="num">Monto</th>
                        <th className="num">Con diferencia</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.invoices.map((i) => (
                        <tr key={i.kind}>
                          <td>{invoiceLabels[i.kind] ?? i.kind}</td>
                          <td className="num">{i.count}</td>
                          <td className="num">{formatMoneyText(i.amount)}</td>
                          <td className="num">
                            {i.mismatches > 0 ? (
                              <Badge tone="warn">{i.mismatches}</Badge>
                            ) : (
                              0
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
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
