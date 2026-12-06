import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../shared/types";
import { DashboardPage } from "./DashboardPage";

const ADVISOR = "0198aaaa-0000-7000-8000-000000000001";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The summary, with the times of the attention list set against the present so the text on screen is predictable. */
function makeSummary() {
  const now = Date.now();
  const iso = (offset: number) => new Date(now + offset).toISOString();
  const item = (n: number, kind: string, extra: object) => ({
    saleId: `0198bbbb-0000-7000-8000-00000000000${n}`,
    saleCode: `EF-2026-0004${n}`,
    customerName: "Embajada de Japón",
    vehicle: "Hilux SR",
    advisorId: ADVISOR,
    advisorName: "Ana Rojas",
    taskNumber: 8,
    taskName: "Trámite Aduanero",
    kind,
    dueDate: null,
    waitingSince: null,
    ...extra,
  });
  return {
    period: { from: "2026-08-25", to: "2026-11-22" },
    generatedAt: "2026-11-22T15:00:00Z",
    kpis: {
      activeSales: 32,
      createdInPeriod: 12,
      completedInPeriod: 5,
      cancelledInPeriod: 1,
      closingRate: 83.3,
      overdueTasks: 4,
      approachingTasks: 1,
      stalledTasks: 10,
    },
    previous: {
      period: { from: "2026-05-27", to: "2026-08-24" },
      createdInPeriod: 10,
      completedInPeriod: 8,
      cancelledInPeriod: 2,
      closingRate: 80,
    },
    trendUnit: "week",
    trend: [
      { start: "2026-11-09", created: 5, completed: 2, cancelled: 0 },
      { start: "2026-11-16", created: 7, completed: 3, cancelled: 1 },
    ],
    milestones: [1, 2, 3, 4, 5, 6].map((number) => ({
      number,
      name: `Hito ${number}`,
      activeSales: number === 2 ? 4 : 0,
      onTime: number === 2 ? 2 : 0,
      approaching: number === 2 ? 1 : 0,
      overdue: number === 2 ? 1 : 0,
      stalled: 0,
    })),
    attention: {
      total: 3,
      items: [
        item(2, "overdue", { dueDate: iso(-(2 * DAY + 3 * HOUR)) }),
        item(3, "approaching", { dueDate: iso(5 * HOUR + 30 * MIN + 20_000) }),
        item(4, "stalled", {
          waitingSince: iso(-(3 * DAY + 4 * HOUR + 20_000)),
        }),
      ],
    },
  };
}

const DEADLINES: Record<number, number> = {
  2: 72,
  3: 288,
  7: 240,
  8: 288,
  9: 720,
  10: 360,
};
const TASK_NAMES = [
  "Cotización",
  "Debida Diligencia",
  "Liquidación",
  "Pago a Grupo Pana",
  "Pago a Toyota",
  "Facturación",
  "Documentos Endosados",
  "Trámite Aduanero",
  "Trámite de Liberación",
  "Inscripción",
  "Transferencia",
  "Equipamiento",
  "Entrega",
];

function makeProcess() {
  return {
    period: { from: "2026-08-25", to: "2026-11-22" },
    generatedAt: "2026-11-22T15:00:00Z",
    kpis: {
      tasksCompleted: 140,
      cycleSampleSize: 19,
      cycleMedianDays: 52.3,
      onTimeTasks: 61,
      lateTasks: 14,
      onTimeRate: 81.3,
      reprocesses: 6,
    },
    previous: {
      period: { from: "2026-05-27", to: "2026-08-24" },
      tasksCompleted: 120,
      cycleMedianDays: 58.1,
      onTimeRate: 78.4,
      reprocesses: 9,
    },
    tasks: TASK_NAMES.map((name, i) => {
      const number = i + 1;
      const hours = DEADLINES[number] ?? null;
      return {
        number,
        name,
        milestone: 1,
        recommendedHours: hours,
        active: { total: 2, onTime: 1, approaching: 0, overdue: 1, stalled: 0 },
        completedInPeriod: 10,
        medianWorkHours: number === 2 ? 60 : number === 3 ? 300 : 12.5,
        medianWaitHours: 30,
        early: hours ? 5 : 0,
        approaching: hours ? 3 : 0,
        late: hours ? 2 : 0,
        onTimeRate: hours ? 80 : null,
      };
    }),
  };
}

const finance = {
  period: { from: "2026-08-25", to: "2026-11-22" },
  generatedAt: "2026-11-22T15:00:00Z",
  pipeline: {
    sales: 2,
    quotedValue: "69001.00",
    finalCommission: "1500.00",
    provisionalCommission: "2500.00",
    awaitingPaymentSales: 3,
    awaitingPaymentValue: "90000.00",
    toyotaDueSales: 1,
    toyotaDueValue: "31000.00",
  },
  completed: {
    sales: 1,
    quotedValue: "34500.50",
    commission: "1500.00",
    averageCommission: "1500.00",
    accessories: "1200.50",
    releaseProcessing: "800.00",
    toyotaAmount: "31000.00",
    commissionVariance: "-120.00",
    commissionVariationSales: 1,
  },
  cash: {
    moneyIn: "34500.50",
    moneyOut: "31000.00",
    net: "3500.50",
    paymentMismatches: 0,
    mismatchAmount: "0.00",
    heldInActiveSales: "0.00",
    inCancelledSales: "0.00",
  },
  invoices: ["toyota", "commission", "accessories", "release_processing"].map(
    (kind, i) => ({
      kind,
      count: 1,
      amount: "100.00",
      mismatches: i === 0 ? 1 : 0,
      mismatchAmount: i === 0 ? "40.00" : "0.00",
      stdDev: i === 0 ? "12.50" : "0.00",
    }),
  ),
  cancelled: { sales: 2, quotedValue: "20000.00" },
  previous: {
    period: { from: "2026-05-27", to: "2026-08-24" },
    completed: {
      sales: 2,
      quotedValue: "20000.00",
      commission: "1000.00",
      averageCommission: "500.00",
      accessories: "0.00",
      releaseProcessing: "0.00",
      toyotaAmount: "0.00",
      commissionVariance: "0.00",
      commissionVariationSales: 0,
    },
    cancelled: { sales: 1, quotedValue: "10000.00" },
    cash: {
      moneyIn: "10000.00",
      moneyOut: "8000.00",
      net: "2000.00",
      paymentMismatches: 0,
      mismatchAmount: "0.00",
      heldInActiveSales: "0.00",
      inCancelledSales: "0.00",
    },
    invoices: ["toyota", "commission", "accessories", "release_processing"].map(
      (kind) => ({
        kind,
        count: 1,
        amount: "50.00",
        mismatches: 0,
        mismatchAmount: "0.00",
        stdDev: "0.00",
      }),
    ),
  },
  trendUnit: "week",
  trend: [
    {
      start: "2026-11-09",
      moneyIn: "10000.00",
      moneyOut: "0.00",
      invoicedCommission: "0.00",
      invoicedAccessories: "0.00",
      invoicedRelease: "0.00",
    },
    {
      start: "2026-11-16",
      moneyIn: "24500.50",
      moneyOut: "31000.00",
      invoicedCommission: "1500.00",
      invoicedAccessories: "1200.50",
      invoicedRelease: "800.00",
    },
  ],
};

const advisors = {
  period: { from: "2026-08-25", to: "2026-11-22" },
  generatedAt: "2026-11-22T15:00:00Z",
  items: [
    {
      advisorId: ADVISOR,
      name: "Ana Rojas",
      isActive: true,
      hasPhoto: false,
      activeSales: 6,
      activeOnTime: 3,
      activeApproaching: 1,
      activeOverdue: 1,
      activeStalled: 1,
      createdInPeriod: 8,
      completedInPeriod: 4,
      cancelledInPeriod: 1,
      closingRate: 80,
      medianCycleDays: 21.5,
      overdueTasks: 1,
      tasksCompleted: 37,
      tasksCompletedLate: 5,
      tasksOnTimeRate: 84.4,
      pipelineValue: "69001.00",
      completedValue: "138002.00",
      commission: "6000.00",
    },
  ],
};

/** The system tab, with the failed emails by type as the test sets them. */
function makeSystem(failedByType: { type: string; count: number }[]) {
  return {
    period: { from: "2026-08-25", to: "2026-11-22" },
    generatedAt: "2026-11-22T15:00:00Z",
    staff: { admins: 1, managers: 1, advisors: 3, inactive: 0, lockedNow: 0 },
    notifications: {
      pendingNow: 0,
      oldestPendingAt: null,
      sent: 10,
      failed: failedByType.reduce((n, f) => n + f.count, 0),
      skipped: 0,
      failedByType,
    },
    security: {
      successfulLogins: 20,
      failedLogins: 2,
      lockedAttempts: 1,
      passwordResets: 0,
    },
  };
}

const mix = (
  key: string,
  label: string,
  active: number,
  completed: number,
  cancelled: number,
) => ({
  key,
  label,
  total: active + completed + cancelled,
  active,
  completed,
  cancelled,
});

const market = {
  period: { from: "2026-08-25", to: "2026-11-22" },
  generatedAt: "2026-11-22T15:00:00Z",
  models: [mix("m1", "Corolla Cross", 3, 2, 1)],
  versions: [mix("v1", "Corolla Cross XEI", 3, 2, 1)],
  colors: [mix("blanco", "Blanco", 3, 2, 1)],
  categories: [mix("camioneta", "camioneta", 4, 2, 1)],
  customerTypes: [mix("embajada", "embajada", 2, 1, 0)],
  temperatures: [
    {
      temperature: "hot",
      total: 3,
      active: 1,
      completed: 1,
      cancelled: 1,
      closingRate: 50,
    },
    {
      temperature: "warm",
      total: 1,
      active: 1,
      completed: 0,
      cancelled: 0,
      closingRate: null,
    },
    {
      temperature: "cold",
      total: 0,
      active: 0,
      completed: 0,
      cancelled: 0,
      closingRate: null,
    },
  ],
  distinct: { models: 4, versions: 7, colors: 5, customers: 9 },
  previous: {
    period: { from: "2026-05-27", to: "2026-08-24" },
    distinct: { models: 2, versions: 7, colors: 3, customers: 6 },
  },
  cancellations: {
    total: 2,
    byCategory: [
      { category: "customer_withdrew", count: 2, amount: "41000.00" },
    ],
    byTask: [
      { number: 2, name: "Cotización aceptada", count: 2, amount: "41000.00" },
    ],
  },
};

interface Call {
  path: string;
  params: URLSearchParams;
}
let calls: Call[];
let failSummary: boolean;
let failedEmails: { type: string; count: number }[];
/** How long a mocked request takes, in ms. A real one is never instant. */
let latency: number;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => {
  calls = [];
  failSummary = false;
  failedEmails = [];
  latency = 0;
  // jsdom has no ResizeObserver, which the charts use to measure themselves.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const path = url.pathname.replace("/api/v1", "");
      calls.push({ path, params: url.searchParams });
      if (latency > 0) await new Promise((r) => setTimeout(r, latency));
      if (path === "/advisors")
        return json({
          items: [
            {
              id: ADVISOR,
              firstName: "Ana",
              lastName: "Rojas",
              hasPhoto: false,
            },
          ],
        });
      if (path === "/catalog/selectable") return json({ items: [] });
      if (path === "/dashboard/summary")
        return failSummary
          ? json(
              {
                error: {
                  code: "INTERNAL_ERROR",
                  message: "El servidor no responde.",
                },
              },
              500,
            )
          : json(makeSummary());
      if (path === "/dashboard/finance") return json(finance);
      if (path === "/dashboard/process") return json(makeProcess());
      if (path === "/dashboard/advisors") return json(advisors);
      if (path === "/dashboard/market") return json(market);
      if (path === "/dashboard/system") return json(makeSystem(failedEmails));
      return json(
        { error: { code: "ROUTE_NOT_FOUND", message: "Ruta no encontrada." } },
        404,
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderPage(role: Role, path = "/dashboard") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage role={role} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const summaryCalls = () => calls.filter((c) => c.path === "/dashboard/summary");

describe("DashboardPage, refresh", () => {
  afterEach(() => vi.useRealTimers());

  it("has no refresh button and asks for fresh numbers by itself every minute", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    expect(
      screen.queryByRole("button", { name: /^Actualizar$/ }),
    ).not.toBeInTheDocument();
    const before = summaryCalls().length;
    // With an instant answer the "fetching" state would never be rendered, so the refresh takes a little, as a
    // real request does.
    latency = 100;
    await vi.advanceTimersByTimeAsync(MIN);
    await waitFor(() => expect(summaryCalls().length).toBeGreaterThan(before));
    // The numbers stay on screen, dimmed for a moment so the refresh is noticed even when it is quick.
    const tab = () => document.querySelector(".dash-tab");
    expect(screen.getByText("Ventas activas")).toBeInTheDocument();
    await waitFor(() => expect(tab()).toHaveClass("is-refreshing"));
    await vi.advanceTimersByTimeAsync(1000);
    await waitFor(() => expect(tab()).not.toHaveClass("is-refreshing"));
  });
});

describe("DashboardPage", () => {
  it("opens on the summary with the cards split into 'Ahora' and 'En el periodo'", async () => {
    renderPage("sales_manager");
    expect(await screen.findByText("Ventas activas")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ahora" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "En el periodo" }),
    ).toBeInTheDocument();
    const active = screen
      .getByText("Ventas activas")
      .closest(".kpi") as HTMLElement;
    expect(within(active).getByText("32")).toBeInTheDocument();
    const late = screen
      .getByText("Con retraso", { selector: ".kpi-label" })
      .closest(".kpi") as HTMLElement;
    expect(within(late).getByText("4")).toBeInTheDocument();
    expect(within(late).getByText("12.5 % de las activas")).toBeInTheDocument();
    expect(screen.getByText("83.3 %")).toBeInTheDocument();
    expect(
      screen.getByText(/5 de 6 resueltas · antes 80 %/),
    ).toBeInTheDocument();
    // The default period is the last 90 days.
    const first = summaryCalls()[0].params;
    expect(first.get("to")! > first.get("from")!).toBe(true);
  });

  it("explains the cards whose meaning is not obvious, and only those", async () => {
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    expect(
      screen.getByText(
        "Ventas activas cuya tarea en curso ya pasó su fecha límite.",
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("tooltip")).toHaveLength(4); // late, approaching, not started, closing rate
    const active = screen
      .getByText("Ventas activas")
      .closest(".kpi") as HTMLElement;
    expect(within(active).queryByRole("tooltip")).not.toBeInTheDocument();
    const created = screen.getByText("Creadas").closest(".kpi") as HTMLElement;
    expect(within(created).queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("compares each period card with the previous period, green for better and red for worse", async () => {
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    const card = (label: string) =>
      screen
        .getByText(label, { selector: ".kpi-label" })
        .closest(".kpi") as HTMLElement;
    // Created: 12 against 10. Neither better nor worse.
    expect(
      within(card("Creadas")).getByText("+20 %", { exact: false }),
    ).toBeInTheDocument();
    expect(card("Creadas").querySelector(".delta")).toHaveClass("is-flat");
    expect(within(card("Creadas")).getByText("Antes: 10")).toBeInTheDocument();
    // Completed: 5 against 8, fewer is worse.
    expect(
      within(card("Completadas")).getByText("-37.5 %", { exact: false }),
    ).toBeInTheDocument();
    expect(card("Completadas").querySelector(".delta")).toHaveClass("is-bad");
    // Cancelled: 1 against 2, fewer is better.
    expect(
      within(card("Canceladas")).getByText("-50 %", { exact: false }),
    ).toBeInTheDocument();
    expect(card("Canceladas").querySelector(".delta")).toHaveClass("is-good");
  });

  it("shows exactly how late, how soon or how long each task in the attention list is", async () => {
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    expect(screen.getByText("2 d 3 h de retraso")).toBeInTheDocument();
    expect(screen.getByText("Faltan 5 h 30 min")).toBeInTheDocument();
    expect(screen.getByText("Hace 3 d 4 h sin iniciar")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "EF-2026-00042" });
    expect(link).toHaveAttribute(
      "href",
      "/sales/0198bbbb-0000-7000-8000-000000000002",
    );
    expect(
      screen.getByText("Con retraso", { selector: ".badge" }),
    ).toBeInTheDocument();
  });

  it("names the trend after the unit the server chose", async () => {
    renderPage("sales_manager");
    expect(await screen.findByText("Evolución semanal")).toBeInTheDocument();
  });

  it("gives an Advisor neither the team nor the system tab, and never sends an advisor filter", async () => {
    renderPage("sales_advisor", `/dashboard?advisor=${ADVISOR}`);
    await screen.findByText("Ventas activas");
    const tabs = within(
      screen.getByRole("tablist", { name: "Secciones del panel" }),
    );
    expect(tabs.getByRole("tab", { name: "Finanzas" })).toBeInTheDocument();
    expect(
      tabs.queryByRole("tab", { name: "Asesores" }),
    ).not.toBeInTheDocument();
    expect(
      tabs.queryByRole("tab", { name: "Sistema" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Asesor")).not.toBeInTheDocument();
    expect(summaryCalls().every((c) => !c.params.has("advisorId"))).toBe(true);
  });

  it("lets a Manager filter by advisor and open the team tab; only an Admin gets the system tab", async () => {
    const user = userEvent.setup();
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    expect(screen.getByRole("tab", { name: "Asesores" })).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "Sistema" }),
    ).not.toBeInTheDocument();
    await screen.findByRole("option", { name: "Ana Rojas" });
    await user.selectOptions(screen.getByLabelText("Asesor"), ADVISOR);
    await waitFor(() =>
      expect(
        summaryCalls().some((c) => c.params.get("advisorId") === ADVISOR),
      ).toBe(true),
    );
  });

  it("shows the system tab to an Admin", async () => {
    renderPage("system_admin");
    await screen.findByText("Ventas activas");
    expect(screen.getByRole("tab", { name: "Sistema" })).toBeInTheDocument();
  });

  it("loads a tab only when it is opened", async () => {
    const user = userEvent.setup();
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    expect(calls.some((c) => c.path === "/dashboard/finance")).toBe(false);
    await user.click(screen.getByRole("tab", { name: "Finanzas" }));
    expect(await screen.findByText("Comisión esperada")).toBeInTheDocument();
    expect(screen.getAllByText(/34[,\s]?50[01]/).length).toBeGreaterThan(0);
  });

  it("explains a failure and lets the person retry", async () => {
    const user = userEvent.setup();
    failSummary = true;
    renderPage("sales_manager");
    expect(
      await screen.findByText("No pudimos cargar este panel"),
    ).toBeInTheDocument();
    failSummary = false;
    await user.click(screen.getByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByText("Ventas activas")).toBeInTheDocument();
  });

  it("renames and extends the team table with the task and value columns", async () => {
    renderPage("sales_manager", "/dashboard?tab=advisors");
    const header = await screen.findByRole("columnheader", { name: "Cierre" });
    const table = header.closest("table") as HTMLElement;
    const names = within(table)
      .getAllByRole("columnheader")
      .map((th) => th.textContent);
    // Two header rows: the groups first (sales, tasks, finance), then the columns under each of them.
    expect(names).toEqual([
      "Asesor",
      "Ventas",
      "Tareas",
      "Finanzas (USD)",
      "En curso",
      "Creadas",
      "Completadas",
      "Canceladas",
      "Cierre",
      "Ciclo",
      "Completadas",
      "Con retraso",
      "A tiempo",
      "Valor en curso",
      "Valor completado",
      "Comisión",
    ]);
    const row = within(table)
      .getByRole("link", { name: /Ana Rojas/ })
      .closest("tr") as HTMLElement;
    expect(within(row).getByText("37")).toBeInTheDocument();
    expect(within(row).getByText(/84[.,]4 %/)).toBeInTheDocument();
    expect(within(row).getByText(/138[,\s]?002[.,]00/)).toBeInTheDocument();
  });

  it("merges the advisors charts into one panel with a menu to switch what it plots", async () => {
    const user = userEvent.setup();
    renderPage("sales_manager", "/dashboard?tab=advisors");
    expect(
      await screen.findByRole("heading", { name: "Ventas por asesor" }),
    ).toBeInTheDocument();
    // It opens on the active sales, split by how they are doing.
    expect(
      screen.getByRole("img", {
        name: /Ana Rojas, 3 en plazo, 1 por vencer, 1 con retraso, 1 sin iniciar/,
      }),
    ).toBeInTheDocument();

    const menu = screen.getByRole("button", {
      name: "Cambiar lo que muestra el gráfico",
    });
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Completadas y canceladas" }),
    );
    expect(
      screen.getByRole("img", {
        name: /Ana Rojas, 4 completadas, 1 canceladas/,
      }),
    ).toBeInTheDocument();

    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Ciclo (mediana)" }),
    );
    expect(
      screen.getByRole("img", {
        name: /Ciclo mediano por asesor: Ana Rojas, /,
      }),
    ).toBeInTheDocument();

    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Comisión total" }),
    );
    expect(
      screen.getByRole("img", {
        name: /Comisión total por asesor: Ana Rojas, /,
      }),
    ).toBeInTheDocument();
  });

  it("shows the access events as a plain section, without the panel around them", async () => {
    renderPage("system_admin", "/dashboard?tab=system");
    const heading = await screen.findByRole("heading", {
      name: "Ingresos de colaboradores",
    });
    expect(heading).toHaveClass("dash-section");
    expect(heading.closest(".panel")).toBeNull();
    expect(
      screen.queryByText("Eventos de acceso en el periodo"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Ingresos correctos")).toBeInTheDocument();
  });

  it("charts the failed emails by type, and hides the chart when none failed", async () => {
    failedEmails = [
      { type: "sale_unassigned", count: 2 },
      { type: "milestone_task_1", count: 1 },
    ];
    renderPage("system_admin", "/dashboard?tab=system");
    expect(
      await screen.findByRole("heading", { name: "Correos fallidos por tipo" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: /Venta reasignada \(asesor anterior\), 2; Hito 1 · Tarea 1, 1/,
      }),
    ).toBeInTheDocument();
  });

  it("does not draw the failed emails chart when no email failed", async () => {
    renderPage("system_admin", "/dashboard?tab=system");
    await screen.findByRole("heading", { name: "Ingresos de colaboradores" });
    expect(
      screen.queryByRole("heading", { name: "Correos fallidos por tipo" }),
    ).not.toBeInTheDocument();
  });

  it("opens the market tab with four counts of what was sold and to whom", async () => {
    renderPage("sales_manager", "/dashboard?tab=market");
    await screen.findByText("Clientes");
    const cards = Array.from(document.querySelectorAll<HTMLElement>(".kpi"));
    expect(
      cards.map((card) => card.querySelector(".kpi-label")?.textContent),
    ).toEqual(["Modelos", "Versiones", "Colores", "Clientes"]);
    // Each card shows its count and what it was in the previous period; the explanation sits in its info icon.
    const counts = [
      ["4", "Antes: 2"],
      ["7", "Antes: 7"],
      ["5", "Antes: 3"],
      ["9", "Antes: 6"],
    ];
    cards.forEach((card, i) => {
      expect(within(card).getByText(counts[i][0])).toBeInTheDocument();
      expect(within(card).getByText(counts[i][1])).toBeInTheDocument();
      expect(within(card).getByRole("tooltip")).toBeInTheDocument();
    });
    expect(
      screen.queryByText("Con ventas creadas en el periodo"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Temperatura alta/)).not.toBeInTheDocument();
  });

  it("switches the market chart between models, versions, colors and categories", async () => {
    const user = userEvent.setup();
    renderPage("sales_manager", "/dashboard?tab=market");
    expect(
      await screen.findByRole("heading", { name: "Modelos más vendidos" }),
    ).toBeInTheDocument();
    const menu = screen.getByRole("button", {
      name: "Cambiar lo que muestra el gráfico",
    });
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Categorías" }),
    );
    expect(
      screen.getByRole("heading", { name: "Categorías más vendidas" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: /Categorías más vendidas: Camioneta, 7 ventas/,
      }),
    ).toBeInTheDocument();
  });

  it("shows the customer types next to the temperature pie, and the cancellations below", async () => {
    renderPage("sales_manager", "/dashboard?tab=market");
    expect(
      await screen.findByRole("heading", { name: "Tipo de cliente" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Ventas creadas por temperatura: Alta, 3; Media, 1; Baja, 0",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Cancelaciones por motivo" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Cancelaciones por tarea" }),
    ).toBeInTheDocument();
  });
});

describe("DashboardPage, process tab", () => {
  const open = async () => {
    renderPage("sales_manager", "/dashboard?tab=process");
    await screen.findByText("Tareas completadas");
  };
  const card = (label: string) =>
    screen
      .getByText(label, { selector: ".kpi-label" })
      .closest(".kpi") as HTMLElement;

  it("shows four cards in a deliberate order: volume, compliance, speed and rework", async () => {
    await open();
    const labels = [...document.querySelectorAll(".kpi-label")].map(
      (e) => e.textContent,
    );
    expect(labels).toEqual([
      "Tareas completadas",
      "Plazos cumplidos",
      "Ciclo completo",
      "Reprocesos",
    ]);
    expect(screen.queryByText("Ciclo completo (p90)")).not.toBeInTheDocument();
    expect(screen.queryByText("Tareas reabiertas")).not.toBeInTheDocument();
  });

  it("explains every card and compares each one with the previous period", async () => {
    await open();
    expect(screen.getAllByRole("tooltip")).toHaveLength(4);
    // Completed tasks: 140 against 120, neither good nor bad.
    expect(
      within(card("Tareas completadas")).getByText("140"),
    ).toBeInTheDocument();
    expect(
      within(card("Tareas completadas")).getByText("+16.7 %", { exact: false }),
    ).toBeInTheDocument();
    expect(card("Tareas completadas").querySelector(".delta")).toHaveClass(
      "is-flat",
    );
    // Compliance is a rate, so it moves in percentage points: 81.3 against 78.4 is better.
    expect(
      within(card("Plazos cumplidos")).getByText("81.3 %"),
    ).toBeInTheDocument();
    expect(
      within(card("Plazos cumplidos")).getByText("+2.9 pp", { exact: false }),
    ).toBeInTheDocument();
    expect(
      within(card("Plazos cumplidos")).getByText("Antes: 78.4 %"),
    ).toBeInTheDocument();
    expect(card("Plazos cumplidos").querySelector(".delta")).toHaveClass(
      "is-good",
    );
    expect(
      within(card("Plazos cumplidos")).getByText("61 de 75 tareas con plazo"),
    ).toBeInTheDocument();
    // Cycle time: a shorter cycle is better.
    expect(
      within(card("Ciclo completo")).getByText("52.3 d"),
    ).toBeInTheDocument();
    expect(
      within(card("Ciclo completo")).getByText("Antes: 58.1 d"),
    ).toBeInTheDocument();
    expect(card("Ciclo completo").querySelector(".delta")).toHaveClass(
      "is-good",
    );
    // Rework: fewer is better.
    expect(within(card("Reprocesos")).getByText("6")).toBeInTheDocument();
    expect(card("Reprocesos").querySelector(".delta")).toHaveClass("is-good");
  });

  it("switches the bottleneck card between the sales per task and the times with a dropdown menu", async () => {
    const user = userEvent.setup();
    await open();
    const menu = screen.getByRole("button", {
      name: "Cambiar lo que muestra el gráfico",
    });
    // The card switches with a menu, not with tabs of its own (the page-level tabs are outside it).
    expect(
      within(menu.closest(".panel") as HTMLElement).queryByRole("tablist"),
    ).not.toBeInTheDocument();
    expect(menu).toHaveTextContent("Ventas por tarea");
    expect(
      screen.getByText(/Ventas en curso por tarea actual/),
    ).toBeInTheDocument();
    await user.click(menu);
    await user.click(await screen.findByRole("menuitem", { name: "Tiempos" }));
    expect(menu).toHaveTextContent("Tiempos");
    expect(
      screen.getByText(/La marca negra es el plazo recomendado/),
    ).toBeInTheDocument();
    expect(screen.getByText("Espera antes de iniciar")).toBeInTheDocument();
  });

  it("shows the deadline compliance on a row of its own, as shares with plain names", async () => {
    await open();
    const heading = screen.getByRole("heading", {
      name: "Cumplimiento de plazos",
    });
    expect(heading.closest(".dash-grid")).toBeNull();
    const chart = screen.getByRole("img", {
      name: /Cumplimiento de plazos: 2\. Debida Diligencia, 5 en plazo, 3 por vencer, 2 con retraso/,
    });
    expect(chart).toBeInTheDocument();
    expect(chart.getAttribute("aria-label")).not.toMatch(/80 %/);
  });

  it("compares the working time with the recommended duration, with badges where less is better", async () => {
    await open();
    const table = screen.getByRole("table");
    const head = table.querySelector("thead") as HTMLElement;
    expect(
      within(head)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual([
      "Tarea",
      "Trabajo (mediana)",
      "Plazo recomendado",
      "Diferencia",
      "Diferencia %",
      "A tiempo",
      "Con retraso",
      "% a tiempo",
    ]);
    const rowOf = (name: string) =>
      within(table).getByText(name).closest("tr") as HTMLElement;
    // 60 h of work against 72 h: 83% of the time, so a warning, and 12 h under.
    const warn = rowOf("2. Debida Diligencia");
    expect(within(warn).getByText("3 d")).toBeInTheDocument();
    expect(within(warn).getByText(/2[.,]5 d/)).toBeInTheDocument();
    expect(within(warn).getByText("−12 h")).toHaveClass("badge-warn");
    expect(within(warn).getByText(/−16[.,]7 %/)).toHaveClass("badge-warn");
    // 300 h against 288 h: past the deadline, so late.
    const late = rowOf("3. Liquidación");
    expect(within(late).getByText("+12 h")).toHaveClass("badge-late");
    expect(within(late).getByText(/\+4[.,]2 %/)).toHaveClass("badge-late");
    // 12.5 h against 288 h: well under 80%, so good.
    const good = rowOf("8. Trámite Aduanero");
    expect(within(good).getByText(/−11[.,]5 d/)).toHaveClass("badge-done");
  });

  it("summarizes the deadlines by task, only for tasks that have one, with a total", async () => {
    await open();
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    // Header, six tasks with a deadline, and the total.
    expect(rows).toHaveLength(8);
    expect(within(table).getByText("8. Trámite Aduanero")).toBeInTheDocument();
    expect(within(table).queryByText("1. Cotización")).not.toBeInTheDocument();
    const total = rows[rows.length - 1];
    expect(within(total).getByText("61")).toBeInTheDocument();
    expect(within(total).getByText("14")).toBeInTheDocument();
    expect(within(total).getByText("81.3 %")).toBeInTheDocument();
  });

  it("no longer has the cancellation charts or the table of times", async () => {
    await open();
    expect(
      screen.queryByText("Cancelaciones por motivo"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Cancelaciones por tarea"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Tiempos por tarea")).not.toBeInTheDocument();
  });

  describe("finance cards", () => {
    const cardOf = (label: string) =>
      Array.from(document.querySelectorAll<HTMLElement>(".kpi")).find(
        (card) => card.querySelector(".kpi-label")?.textContent === label,
      ) as HTMLElement;

    async function openFinance() {
      renderPage("sales_manager", "/dashboard?tab=finance");
      await screen.findByText("Comisión esperada");
    }

    it("groups the cards in today's positions and the period's flows, in the order of the design", async () => {
      await openFinance();
      const labels = Array.from(document.querySelectorAll(".kpi-label")).map(
        (l) => l.textContent,
      );
      expect(labels).toEqual([
        "Valor en curso",
        "Por cobrar",
        "Por pagar a Toyota",
        "Comisión esperada",
        "Valor de ventas completadas",
        "Ticket promedio",
        "Valor perdido por cancelaciones",
        "Cierre en valor",
        "Cobrado",
        "Pagado a Toyota",
        "Flujo neto",
        "Facturado",
        "Comisión final",
        "Comisión promedio",
        "Variación de comisión",
        "Diferencias de monto",
      ]);
      expect(screen.getByRole("heading", { name: "Hoy" })).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "En el periodo" }),
      ).toBeInTheDocument();
    });

    it("tells what is left to collect, to pay Toyota and expected as commission", async () => {
      await openFinance();
      expect(cardOf("Valor en curso")).toHaveTextContent(/69[,\s.]?001/);
      expect(cardOf("Valor en curso")).toHaveTextContent("2 ventas activas");
      expect(cardOf("Por cobrar")).toHaveTextContent(/90[,\s.]?000/);
      expect(cardOf("Por cobrar")).toHaveTextContent(
        "3 ventas esperando el pago",
      );
      expect(cardOf("Por pagar a Toyota")).toHaveTextContent(/31[,\s.]?000/);
      expect(cardOf("Por pagar a Toyota")).toHaveTextContent(
        "1 venta ya cobrada",
      );
      expect(cardOf("Comisión esperada")).toHaveTextContent(/4[,\s.]?000/);
      expect(cardOf("Comisión esperada")).toHaveTextContent(
        /USD 1[,\s.]?500 final · USD 2[,\s.]?500 provisional/,
      );
      // Only the cards that need an explanation carry the info icon.
      expect(
        within(cardOf("Valor en curso")).queryByRole("tooltip"),
      ).toBeNull();
      expect(
        within(cardOf("Por cobrar")).getByRole("tooltip"),
      ).toBeInTheDocument();
    });

    it("compares the period flows with the previous period and shows whole dollars", async () => {
      await openFinance();
      const sold = cardOf("Valor de ventas completadas");
      expect(sold).toHaveTextContent(/34[,\s.]?50[01]/);
      expect(sold).toHaveTextContent(/Antes: .*20[,\s.]?000/);
      expect(sold.querySelector(".delta")).toHaveClass("is-good");
      // Lost value going up is bad news.
      expect(
        cardOf("Valor perdido por cancelaciones").querySelector(".delta"),
      ).toHaveClass("is-bad");
      // Paying Toyota is neutral whatever way it moves.
      expect(cardOf("Pagado a Toyota").querySelector(".delta")).toHaveClass(
        "is-flat",
      );
      // 34,500.5 / (34,500.5 + 20,000) = 63.3 %, against 66.7 % before.
      expect(cardOf("Cierre en valor")).toHaveTextContent(/63[.,]3 %/);
      expect(cardOf("Cierre en valor")).toHaveTextContent(/Antes: 66[.,]7 %/);
      for (const label of [
        "Valor de ventas completadas",
        "Cobrado",
        "Facturado",
        "Comisión final",
      ]) {
        expect(
          cardOf(label).querySelector(".kpi-value")?.textContent,
        ).not.toMatch(/[.,]\d{2}(?!\d)/);
      }
    });

    it("shows the commission as a share of the price and warns when the liquidation lowered it", async () => {
      await openFinance();
      // 1,500 / 34,500.5 = 4.3 %
      expect(cardOf("Comisión final")).toHaveTextContent(
        /4[.,]3 % del precio cotizado/,
      );
      const drift = cardOf("Variación de comisión");
      expect(drift).toHaveClass("is-warn");
    });

    it("counts as invoiced only what Grupo Pana invoices, never the Toyota invoice", async () => {
      await openFinance();
      const invoiced = cardOf("Facturado");
      // 100 each: commission, accessories and release, without the Toyota one. 50 each before.
      expect(invoiced.querySelector(".kpi-value")).toHaveTextContent(/300$/);
      expect(invoiced).toHaveTextContent(/Antes: .*150/);
      expect(within(invoiced).getByRole("tooltip")).toHaveTextContent(
        /no es un ingreso de Grupo Pana/,
      );
    });

    it("colors a few cards: green for what came in, amber for what waits, red for what was lost", async () => {
      await openFinance();
      for (const label of [
        "Valor de ventas completadas",
        "Cobrado",
        "Flujo neto",
        "Comisión final",
      ]) {
        expect(cardOf(label)).toHaveClass("is-done");
      }
      expect(cardOf("Por cobrar")).toHaveClass("is-warn");
      expect(cardOf("Valor perdido por cancelaciones")).toHaveClass("is-late");
      expect(cardOf("Ticket promedio")).not.toHaveClass("is-done");
    });

    it("compares the commission variation with the previous period and counts the sales behind it", async () => {
      await openFinance();
      const drift = cardOf("Variación de comisión");
      expect(drift).toHaveTextContent("1 venta con variación");
      expect(drift.querySelector(".delta")).not.toBeNull();
      expect(drift).toHaveTextContent(/Antes: .*0/);
    });

    it("plots the money by week as columns with a line for the difference, and invoices under a menu", async () => {
      const user = userEvent.setup();
      await openFinance();
      expect(
        screen.getByRole("heading", { name: "Evolución semanal" }),
      ).toBeInTheDocument();
      const menu = screen.getByRole("button", {
        name: "Cambiar lo que muestra el gráfico",
      });
      expect(menu).toHaveTextContent("Cobrado y pagado a Toyota");
      expect(
        screen.getByRole("img", {
          name: /Dinero por semana: .*diferencia -6499\.5/,
        }),
      ).toBeInTheDocument();
      await user.click(menu);
      await user.click(
        await screen.findByRole("menuitem", {
          name: "Facturación de Grupo Pana",
        }),
      );
      expect(
        screen.getByRole("img", {
          name: /Facturación por semana: .*comisión 1500, accesorios 1200\.5, trámite de liberación 800/,
        }),
      ).toBeInTheDocument();
    });

    it("lays the completed sales out by width: quoted, Toyota and income, and what the income is made of", async () => {
      await openFinance();
      // The quoted value heads the flow. Below it come two bars: what goes to Toyota and the income, and then what
      // the income is made of. Each part of a bar is a segment whose tooltip names it.
      expect(document.querySelector(".flow-total-label")).toHaveTextContent(
        "Valor cotizado",
      );
      const segments = Array.from(
        document.querySelectorAll<HTMLElement>(".flow-seg"),
      );
      const nameOf = (segment: HTMLElement) =>
        segment.querySelector("[role=tooltip] strong")?.textContent;
      const tile = (label: string) =>
        segments.find((segment) => nameOf(segment) === label) as HTMLElement;
      expect(segments.map(nameOf)).toEqual([
        "Monto final a Toyota",
        "Ingreso total",
        "Comisión total",
        "Accesorios",
        "Trámite de liberación",
      ]);
      // Toyota took 31,000 of 34,500.5 and Grupo Pana kept 3,500.5: the tiles' widths follow that.
      const width = (label: string) => parseFloat(tile(label).style.flex);
      expect(
        width("Monto final a Toyota") / width("Ingreso total"),
      ).toBeCloseTo(31000 / 3500.5, 1);
      // The income is the commission plus the accessories plus the release processing.
      expect(width("Comisión total") / width("Accesorios")).toBeCloseTo(
        1500 / 1200.5,
        1,
      );
      // The exact value and the percentages are there for the tiles too narrow to show them.
      const income = within(tile("Ingreso total")).getByRole("tooltip");
      expect(income).toHaveTextContent(/34[,\s.]?500|3[,\s.]?500[.,]50/);
      expect(income).toHaveTextContent(/10[.,]1 % del valor cotizado/);
      expect(
        within(tile("Comisión total")).getByRole("tooltip"),
      ).toHaveTextContent(/42[.,]9 % del ingreso total/);
    });

    it("lists the invoices by kind with their count, total, mean and spread, and the money that differs", async () => {
      await openFinance();
      const heading = screen.getByRole("heading", {
        name: "Facturas del periodo",
      });
      const card = heading.closest(".panel") as HTMLElement;
      expect(card).toHaveTextContent(
        "Según la fecha de la factura y con la facturación completada",
      );
      const table = within(card).getByRole("table");
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((th) => th.textContent),
      ).toEqual([
        "Factura",
        "Cantidad",
        "Monto total",
        "Promedio",
        "Desviación estándar",
        "Con diferencia",
      ]);
      // Amounts carry their currency in the text, as "USD 100.00", never as a "US$" symbol.
      expect(table).not.toHaveTextContent("US$");
      const toyotaRow = within(table)
        .getByText("Toyota")
        .closest("tr") as HTMLElement;
      // One invoice of 100: the total and the mean are both 100, and its spread is 12.50.
      expect(within(toyotaRow).getByText("1")).toBeInTheDocument();
      expect(within(toyotaRow).getAllByText("USD 100.00")).toHaveLength(2);
      expect(within(toyotaRow).getByText("USD 12.50")).toBeInTheDocument();
      // One invoice differs from the expected amount, by 40.
      expect(within(toyotaRow).getByText("1 · USD 40.00")).toHaveClass(
        "badge-warn",
      );
    });

    it("counts the payments and invoices that differ and adds up how far they are", async () => {
      await openFinance();
      const differences = cardOf("Diferencias de monto");
      expect(differences.querySelector(".kpi-value")).toHaveTextContent("1");
      expect(differences).toHaveTextContent("Diferencia total USD 40");
      expect(differences).toHaveClass("is-warn");
      expect(differences).toHaveTextContent("Antes: 0");
    });
  });
});
