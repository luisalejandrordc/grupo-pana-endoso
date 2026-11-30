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

const finance = {
  period: { from: "2026-08-25", to: "2026-11-22" },
  generatedAt: "2026-11-22T15:00:00Z",
  pipeline: {
    sales: 2,
    quotedValue: "69001.00",
    finalCommission: "1500.00",
    provisionalCommission: "2500.00",
  },
  completed: {
    sales: 1,
    quotedValue: "34500.50",
    commission: "1500.00",
    averageCommission: "1500.00",
    accessories: "1200.50",
    releaseProcessing: "800.00",
    toyotaAmount: "31000.00",
  },
  cash: {
    moneyIn: "34500.50",
    moneyOut: "31000.00",
    net: "3500.50",
    paymentMismatches: 0,
    heldInActiveSales: "0.00",
    inCancelledSales: "0.00",
  },
  invoices: ["toyota", "commission", "accessories", "release_processing"].map(
    (kind) => ({
      kind,
      count: 1,
      amount: "100.00",
      mismatches: 0,
    }),
  ),
  monthly: [
    {
      month: "2026-11",
      commission: "1500.00",
      moneyIn: "34500.50",
      moneyOut: "31000.00",
    },
  ],
};

interface Call {
  path: string;
  params: URLSearchParams;
}
let calls: Call[];
let failSummary: boolean;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => {
  calls = [];
  failSummary = false;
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
    expect(within(late).getByText("12,5 % de las activas")).toBeInTheDocument();
    expect(screen.getByText("83,3 %")).toBeInTheDocument();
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
      within(card("Completadas")).getByText("-37,5 %", { exact: false }),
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

  it("loads a tab only when it is opened, and labels recorded money as not accounting", async () => {
    const user = userEvent.setup();
    renderPage("sales_manager");
    await screen.findByText("Ventas activas");
    expect(calls.some((c) => c.path === "/dashboard/finance")).toBe(false);
    await user.click(screen.getByRole("tab", { name: "Finanzas" }));
    expect(await screen.findByText("Comisión provisional")).toBeInTheDocument();
    expect(screen.getByText(/no ingresos contables/)).toBeInTheDocument();
    expect(screen.getAllByText(/34[,\s]?500[.,]50/).length).toBeGreaterThan(0);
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
});
