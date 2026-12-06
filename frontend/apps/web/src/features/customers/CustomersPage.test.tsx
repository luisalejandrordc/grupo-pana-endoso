import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "../../shared/types";
import type { ApiCustomer } from "./api";
import { CustomersPage } from "./CustomersPage";

// ---- a small fake of the customers API, so these tests cover the screen without a backend ----

const person = (over: Partial<ApiCustomer> = {}): ApiCustomer => ({
  id: "11111111-aaaa-bbbb-cccc-000000000001",
  customerType: "diplomatico",
  documentType: "DNI",
  documentNumber: "00123456",
  firstName: "Lucía",
  lastName: "Quispe",
  gender: "F",
  legalName: null,
  displayName: "Lucía Quispe",
  nameSource: "manual",
  nationality: "Peruana",
  phone: "999111222",
  email: "lucia@test.pe",
  contactFirstName: null,
  contactLastName: null,
  contactJobTitle: null,
  isActive: true,
  version: 1,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const embassy = (): ApiCustomer =>
  person({
    id: "22222222-aaaa-bbbb-cccc-000000000002",
    customerType: "embajada",
    documentType: "RUC",
    documentNumber: "20123456789",
    firstName: null,
    lastName: null,
    gender: null,
    legalName: "Embajada de Japón",
    displayName: "Embajada de Japón",
    contactFirstName: "Hiro",
    contactLastName: "Tanaka",
    contactJobTitle: "Agregado",
    email: "japon@test.pe",
    isActive: false,
    activatedAt: "2023-03-02T10:00:00Z",
  });

interface Call {
  method: string;
  path: string;
  params: URLSearchParams;
  body: Record<string, unknown> | null;
}

type Handler = (call: Call) => Response | undefined;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
const apiError = (
  status: number,
  code: string,
  message: string,
  fields?: unknown,
) => json({ error: { code, message, fields } }, status);

let customers: ApiCustomer[];
let calls: Call[];
let override: Handler | null;

function installFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      const call: Call = {
        method: (init?.method ?? "GET").toUpperCase(),
        path: url.pathname.replace("/api/v1", ""),
        params: url.searchParams,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      };
      calls.push(call);
      const custom = override?.(call);
      if (custom) return custom;

      if (call.method === "GET" && call.path === "/customers") {
        const q = (call.params.get("q") ?? "").toLowerCase();
        const type = call.params.get("customerType");
        const status = call.params.get("status") ?? "all";
        const filtered = customers.filter(
          (c) =>
            c.displayName.toLowerCase().includes(q) &&
            (!type || c.customerType === type) &&
            (status === "all" || (status === "active") === c.isActive),
        );
        const page = Number(call.params.get("page") ?? 1);
        const size = Number(call.params.get("pageSize") ?? 20);
        return json({
          items: filtered.slice((page - 1) * size, page * size),
          page,
          pageSize: size,
          total: filtered.length,
        });
      }
      if (call.method === "GET" && call.path === "/customers/lookup")
        return json({ exists: false });
      if (call.method === "POST" && call.path === "/customers") {
        const created = person({
          id: "99999999-aaaa-bbbb-cccc-000000000009",
          ...(call.body as Partial<ApiCustomer>),
          displayName:
            `${call.body?.firstName ?? call.body?.legalName} ${call.body?.lastName ?? ""}`.trim(),
        });
        customers = [created, ...customers];
        return json(created, 201);
      }
      return apiError(404, "ROUTE_NOT_FOUND", "Ruta no encontrada.");
    }),
  );
}

function renderPage(role: Role = "sales_manager", query = "") {
  const toast = vi.fn();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  // The search lives in the page's own box, kept in the address as ?q=.
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[query ? `/?q=${encodeURIComponent(query)}` : "/"]}
      >
        <CustomersPage role={role} toast={toast} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    toast,
    client,
    ...view,
    /** Types into the search box, as a person would. */
    rerenderWith: (q: string) =>
      fireEvent.change(
        screen.getByRole("searchbox", { name: "Buscar clientes" }),
        { target: { value: q } },
      ),
  };
}

const last = <T,>(items: T[]) => items[items.length - 1];
const listCalls = () =>
  calls.filter(
    (c) =>
      c.method === "GET" &&
      c.path === "/customers" &&
      c.params.get("pageSize") === "20",
  );

beforeEach(() => {
  customers = [person(), embassy()];
  calls = [];
  override = null;
  installFetch();
});
afterEach(() => vi.unstubAllGlobals());

// ---- listing ----

describe("listing", () => {
  it("shows the customers and the totals from the API", async () => {
    renderPage();
    expect(await screen.findByText("Lucía Quispe")).toBeInTheDocument();
    expect(screen.getByText("Embajada de Japón")).toBeInTheDocument();
    expect(
      within(screen.getByRole("table")).getByText("Embajada"),
    ).toBeInTheDocument(); // type label, not the raw key
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    expect(screen.getByText("2 registros")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText(/Mostrando/)).toHaveTextContent("1–2 de 2"),
    );
  });

  it("asks the server for the search, filters and page instead of filtering in the browser", async () => {
    const user = userEvent.setup();
    const { rerenderWith } = renderPage();
    await screen.findByText("Lucía Quispe");

    rerenderWith("lucía");
    await waitFor(
      () => expect(last(listCalls())?.params.get("q")).toBe("lucía"),
      { timeout: 2000 },
    );
    expect(await screen.findByText("1 registros")).toBeInTheDocument();
    expect(screen.queryByText("Embajada de Japón")).not.toBeInTheDocument();

    rerenderWith("");
    await user.selectOptions(
      screen.getByLabelText("Tipo de cliente"),
      "embajada",
    );
    await waitFor(() =>
      expect(last(listCalls())?.params.get("customerType")).toBe("embajada"),
    );
    await user.selectOptions(screen.getByLabelText("Estado"), "inactive");
    await waitFor(() =>
      expect(last(listCalls())?.params.get("status")).toBe("inactive"),
    );
    expect(await screen.findByText("Embajada de Japón")).toBeInTheDocument();
  });

  it("pages through results and returns to page 1 when a filter changes", async () => {
    customers = Array.from({ length: 45 }, (_, i) =>
      person({
        id: `id-${i}`,
        displayName: `Cliente ${String(i).padStart(2, "0")}`,
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Cliente 00");
    expect(screen.getByText(/Página 1 de 3/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("Página siguiente"));
    await screen.findByText("Cliente 20");
    expect(last(listCalls())?.params.get("page")).toBe("2");
    expect(screen.getByLabelText("Página anterior")).toBeEnabled();

    await user.click(screen.getByLabelText("Página siguiente"));
    await screen.findByText("Cliente 40");
    expect(screen.getByLabelText("Página siguiente")).toBeDisabled();

    await user.selectOptions(screen.getByLabelText("Estado"), "active");
    await screen.findByText(/Página 1 de 3/);
    expect(last(listCalls())?.params.get("page")).toBe("1");
  });

  it("explains an error and retries on demand", async () => {
    const user = userEvent.setup();
    let failing = true;
    override = (call) =>
      failing &&
      call.path === "/customers" &&
      call.params.get("pageSize") === "20"
        ? apiError(500, "INTERNAL_ERROR", "Ocurrió un error inesperado.")
        : undefined;
    renderPage();
    expect(
      await screen.findByText("No se pudo cargar la lista"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Ocurrió un error inesperado."),
    ).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByText("Lucía Quispe")).toBeInTheDocument();
  });

  it("tells an empty directory from an empty search", async () => {
    customers = [];
    const view = renderPage("sales_advisor");
    expect(await screen.findByText("Aún no hay clientes")).toBeInTheDocument();
    expect(
      screen.getByText(/cuando los creas o cuando se te asigna/),
    ).toBeInTheDocument();
    view.unmount();

    customers = [person()];
    const second = renderPage("sales_manager");
    await screen.findByText("Lucía Quispe");
    second.rerenderWith("zzz");
    expect(
      await screen.findByText("Sin resultados", {}, { timeout: 2000 }),
    ).toBeInTheDocument();
  });
});

// ---- resending the activation link ----

describe("resending the activation link", () => {
  const open = async (name: string, role: Role = "sales_manager") => {
    const view = renderPage(role);
    const user = userEvent.setup();
    await user.click(await screen.findByText(name));
    return {
      ...view,
      user,
      dialog: within(await screen.findByRole("dialog")),
    };
  };

  it("offers it for an active customer who has not set a password, and sends it", async () => {
    // person() has no activation date: they were registered but never set a password.
    const { user, dialog, toast } = await open("Lucía Quispe");
    expect(dialog.getByText("Activación pendiente")).toBeVisible();
    expect(dialog.getByText("Reenviar activación")).toBeVisible();

    override = (call) =>
      call.method === "POST" && call.path.endsWith("/resend-activation")
        ? json({ status: "accepted" }, 202)
        : undefined;
    await user.click(dialog.getByRole("button", { name: "Reenviar enlace" }));

    await waitFor(() =>
      expect(
        calls.filter(
          (c) =>
            c.method === "POST" &&
            c.path ===
              "/customers/11111111-aaaa-bbbb-cccc-000000000001/resend-activation",
        ),
      ).toHaveLength(1),
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Enlace de activación enviado",
          message: "Se envió a lucia@test.pe.",
          tone: "success",
        }),
      ),
    );
  });

  it("does not offer it once the customer has set a password", async () => {
    customers = [person({ activatedAt: "2026-02-01T10:00:00Z" })];
    const { dialog } = await open("Lucía Quispe");
    expect(dialog.getByText("Cuenta activada")).toBeVisible();
    expect(dialog.queryByText("Reenviar activación")).toBeNull();
    expect(
      dialog.queryByRole("button", { name: "Reenviar enlace" }),
    ).toBeNull();
  });

  it("does not offer it for a customer who is inactive, since the server refuses them", async () => {
    customers = [person({ isActive: false })];
    const { dialog } = await open("Lucía Quispe");
    expect(dialog.getByText("Inactivo")).toBeVisible();
    expect(
      dialog.queryByRole("button", { name: "Reenviar enlace" }),
    ).toBeNull();
  });

  it("does not offer it to an advisor, who cannot manage customers' access", async () => {
    const { dialog } = await open("Lucía Quispe", "sales_advisor");
    expect(
      dialog.queryByRole("button", { name: "Reenviar enlace" }),
    ).toBeNull();
  });

  it("says so when the server refuses, in an error notification", async () => {
    const { user, dialog, toast } = await open("Lucía Quispe");
    override = (call) =>
      call.path.endsWith("/resend-activation")
        ? apiError(
            409,
            "ALREADY_ACTIVATED",
            "Este cliente ya activó su cuenta.",
          )
        : undefined;
    await user.click(dialog.getByRole("button", { name: "Reenviar enlace" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "No se pudo reenviar la activación",
          message: "Este cliente ya activó su cuenta.",
          tone: "error",
        }),
      ),
    );
    // The record stays open.
    expect(screen.getByRole("dialog")).toBeVisible();
  });
});

// ---- the lookup icon of the document row ----

describe("the lookup icon of the document row", () => {
  const openCreate = async () => {
    const view = renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo cliente/ }),
    );
    return { ...view, user, dialog: within(await screen.findByRole("dialog")) };
  };
  const icon = (dialog: ReturnType<typeof within>) =>
    dialog.queryByRole("button", { name: "Verificar y autocompletar" });

  it("is an icon without words, in the same row as the document type and number", async () => {
    const { dialog } = await openCreate();
    const button = icon(dialog)!;
    expect(button).toHaveTextContent("");
    expect(button).toHaveAttribute("title", "Verificar y autocompletar");
    expect(button.querySelector("svg")).not.toBeNull();
    const row = button.closest(".document-row") as HTMLElement;
    expect(within(row).getByLabelText("Tipo de documento")).toBeVisible();
    expect(within(row).getByLabelText("Número de documento")).toBeVisible();
  });

  it("is there for a DNI and goes away for the documents that cannot be looked up", async () => {
    const { user, dialog } = await openCreate();
    expect(icon(dialog)).toBeVisible();
    for (const other of ["CE", "PAS", "CDI"]) {
      await user.selectOptions(
        dialog.getByLabelText("Tipo de documento"),
        other,
      );
      expect(icon(dialog)).toBeNull();
    }
    await user.selectOptions(dialog.getByLabelText("Tipo de documento"), "DNI");
    expect(icon(dialog)).toBeVisible();
  });

  it("is there for an organization, whose only document is a RUC", async () => {
    const { user, dialog } = await openCreate();
    await user.selectOptions(
      dialog.getByLabelText("Tipo de cliente"),
      "embajada",
    );
    expect(dialog.getByLabelText("Tipo de documento")).toHaveValue("RUC");
    expect(icon(dialog)).toBeVisible();
  });

  it("is not in the record of an existing customer, which is not looked up again", async () => {
    renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Lucía Quispe"));
    const dialog = within(await screen.findByRole("dialog"));
    expect(icon(dialog)).toBeNull();
  });

  it("says a document is not valid in the card under it, like every other result, not as a red error on the field", async () => {
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "1234567");
    await user.click(icon(dialog)!);

    const card = await dialog.findByText(
      "Ingresa un DNI de 8 dígitos para consultarlo.",
    );
    expect(card.closest(".check-card")).toHaveClass("check-warn");
    expect(dialog.getByLabelText("Número de documento")).not.toHaveAttribute(
      "aria-invalid",
    );
    expect(calls.some((c) => c.path === "/customers/lookup")).toBe(false);
  });

  it("asks for an eleven-digit RUC in the same card for an organization", async () => {
    const { user, dialog } = await openCreate();
    await user.selectOptions(
      dialog.getByLabelText("Tipo de cliente"),
      "embajada",
    );
    await user.type(dialog.getByLabelText("Número de documento"), "2012345");
    await user.click(icon(dialog)!);
    expect(
      await dialog.findByText("Ingresa un RUC de 11 dígitos para consultarlo."),
    ).toBeVisible();
  });

  it("takes the card away as soon as the document changes", async () => {
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "1234567");
    await user.click(icon(dialog)!);
    await dialog.findByText("Ingresa un DNI de 8 dígitos para consultarlo.");
    await user.type(dialog.getByLabelText("Número de documento"), "8");
    expect(
      dialog.queryByText("Ingresa un DNI de 8 dígitos para consultarlo."),
    ).toBeNull();
  });

  it("shows a spinner while it checks, then fills the names", async () => {
    let answer!: (response: Response) => void;
    override = (call) =>
      call.path === "/lookups/identity"
        ? (new Promise<Response>((resolve) => {
            answer = resolve;
          }) as unknown as Response)
        : undefined;
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.click(icon(dialog)!);

    const busy = await dialog.findByRole("button", { name: "Consultando…" });
    expect(busy).toBeDisabled();
    expect(busy.querySelector(".spinner")).not.toBeNull();

    answer(
      json({
        documentType: "DNI",
        documentNumber: "45871236",
        source: "provider",
        firstName: "LUIS ALBERTO",
        lastName: "QUISPE HUAMÁN",
      }),
    );
    expect(await dialog.findByDisplayValue("LUIS ALBERTO")).toBeVisible();
    expect(icon(dialog)).toBeEnabled();
  });
});

// ---- knowing that the customer exists, by itself ----

describe("hearing that the customer exists before filling the form", () => {
  const found = () =>
    person({
      id: "11111111-aaaa-bbbb-cccc-0000000000ff",
      displayName: "Rosa Mendoza",
    });
  const existsFor = (documentNumber: string) => (call: Call) =>
    call.path === "/customers/lookup" &&
    call.params.get("documentNumber") === documentNumber
      ? json({ exists: true, access: "full", customer: found() })
      : undefined;
  const lookups = () => calls.filter((c) => c.path === "/customers/lookup");

  const openCreate = async () => {
    const view = renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo cliente/ }),
    );
    return { ...view, user, dialog: within(await screen.findByRole("dialog")) };
  };
  const typeNumber = async (
    user: ReturnType<typeof userEvent.setup>,
    dialog: ReturnType<typeof within>,
    value: string,
  ) => {
    const box = dialog.getByLabelText("Número de documento");
    await user.clear(box);
    await user.type(box, value);
  };

  it("says so by itself, with no button pressed, for a DNI", async () => {
    override = existsFor("45871236");
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    expect(await dialog.findByText("Rosa Mendoza.")).toBeVisible();
    expect(dialog.getByText("Este cliente ya está registrado:")).toBeVisible();
    // A customer that exists is not created again.
    expect(
      dialog.getByRole("button", { name: "Crear cliente" }),
    ).toBeDisabled();
  });

  it("says so for every type of document, including the ones that cannot be looked up", async () => {
    const { user, dialog } = await openCreate();
    for (const [type, number] of [
      ["CE", "001234567"],
      ["PAS", "AB123456"],
      ["CDI", "CD1234567"],
    ] as const) {
      override = existsFor(number);
      await user.selectOptions(
        dialog.getByLabelText("Tipo de documento"),
        type,
      );
      expect(
        dialog.queryByRole("button", { name: "Verificar y autocompletar" }),
      ).toBeNull();
      await typeNumber(user, dialog, number);
      expect(await dialog.findByText("Rosa Mendoza.")).toBeVisible();
      expect(
        lookups().some(
          (c) =>
            c.params.get("documentType") === type &&
            c.params.get("documentNumber") === number,
        ),
      ).toBe(true);
    }
  });

  it("opens the record of the customer that exists", async () => {
    override = existsFor("45871236");
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await user.click(
      await dialog.findByRole("button", { name: "Abrir ficha" }),
    );
    const record = within(
      await screen.findByRole("dialog", { name: "Ficha del cliente" }),
    );
    expect(record.getByDisplayValue("Lucía")).toBeVisible();
  });

  it("does not ask while the document is not valid, and asks once when it becomes valid", async () => {
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "4587123");
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(lookups()).toHaveLength(0);
    await user.type(dialog.getByLabelText("Número de documento"), "6");
    await waitFor(() => expect(lookups()).toHaveLength(1));
    expect(lookups()[0].params.get("documentNumber")).toBe("45871236");
  });

  it("does not ask while the document is still being typed", async () => {
    const { user, dialog } = await openCreate();
    await user.selectOptions(dialog.getByLabelText("Tipo de documento"), "PAS");
    // A passport is valid from six characters: every key after that could be a question, and none is.
    await user.type(
      dialog.getByLabelText("Número de documento"),
      "AB123456789",
    );
    await waitFor(() => expect(lookups().length).toBeGreaterThan(0));
    expect(lookups()).toHaveLength(1);
    expect(lookups()[0].params.get("documentNumber")).toBe("AB123456789");
  });

  it("remembers the answer: going back to a document already asked about is not asked again", async () => {
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await waitFor(() => expect(lookups()).toHaveLength(1));
    await typeNumber(user, dialog, "45871237");
    await waitFor(() => expect(lookups()).toHaveLength(2));
    await typeNumber(user, dialog, "45871236");
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(lookups()).toHaveLength(2);
  });

  it("says nothing when the document is free", async () => {
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await waitFor(() => expect(lookups()).toHaveLength(1));
    expect(dialog.queryByText(/ya está registrado/)).toBeNull();
    expect(dialog.getByRole("button", { name: "Crear cliente" })).toBeEnabled();
  });

  it("goes away when the document changes to another that is free", async () => {
    override = existsFor("45871236");
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await dialog.findByText("Rosa Mendoza.");
    await typeNumber(user, dialog, "45871237");
    expect(dialog.queryByText("Rosa Mendoza.")).toBeNull();
    expect(dialog.getByRole("button", { name: "Crear cliente" })).toBeEnabled();
  });

  it("tells an advisor the customer exists without opening a record that is not theirs", async () => {
    override = (call) =>
      call.path === "/customers/lookup"
        ? json({
            exists: true,
            access: "name_only",
            brief: {
              id: "x",
              displayName: "Rosa Mendoza",
              customerType: "diplomatico",
            },
          })
        : undefined;
    const view = renderPage("sales_advisor");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo cliente/ }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    await typeNumber(user, dialog, "45871236");
    expect(
      await dialog.findByText(
        /Este cliente ya está registrado como Rosa Mendoza/,
      ),
    ).toBeVisible();
    expect(dialog.queryByRole("button", { name: "Abrir ficha" })).toBeNull();
    expect(
      dialog.getByRole("button", { name: "Crear cliente" }),
    ).toBeDisabled();
    view.unmount();
  });

  it("says when it could not check, without blocking, since saving checks again", async () => {
    override = (call) =>
      call.path === "/customers/lookup"
        ? apiError(
            429,
            "LOOKUP_RATE_LIMITED",
            "Hiciste demasiadas consultas. Espera un momento.",
          )
        : undefined;
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    expect(
      await dialog.findByText(
        /Hiciste demasiadas consultas.*se validará al guardar/,
      ),
    ).toBeVisible();
    expect(dialog.getByRole("button", { name: "Crear cliente" })).toBeEnabled();
  });

  it("does not look for the customer again when the icon is pressed after it was found", async () => {
    override = existsFor("45871236");
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await dialog.findByText("Rosa Mendoza.");
    await user.click(
      dialog.getByRole("button", { name: "Verificar y autocompletar" }),
    );
    expect(lookups()).toHaveLength(1);
    expect(calls.some((c) => c.path === "/lookups/identity")).toBe(false);
  });

  it("uses the answer it already has when the icon is pressed for a free document", async () => {
    override = (call) =>
      call.path === "/lookups/identity"
        ? json({
            documentType: "DNI",
            documentNumber: "45871236",
            source: "provider",
            firstName: "LUIS ALBERTO",
            lastName: "QUISPE HUAMÁN",
          })
        : undefined;
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await waitFor(() => expect(lookups()).toHaveLength(1));
    await user.click(
      dialog.getByRole("button", { name: "Verificar y autocompletar" }),
    );
    expect(await dialog.findByDisplayValue("LUIS ALBERTO")).toBeVisible();
    // Asked about once, not once by itself and again by the icon.
    expect(lookups()).toHaveLength(1);
  });

  it("does not check the customer whose record is open: it is not a new document", async () => {
    renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Lucía Quispe"));
    const dialog = within(await screen.findByRole("dialog"));
    await dialog.findByText("Reenviar activación");
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(lookups()).toHaveLength(0);
  });
});

// ---- the phone, with its country ----

describe("the phone of a customer", () => {
  const openCreate = async () => {
    const view = renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo cliente/ }),
    );
    return { ...view, user, dialog: within(await screen.findByRole("dialog")) };
  };
  const fillPerson = async (
    user: ReturnType<typeof userEvent.setup>,
    dialog: ReturnType<typeof within>,
  ) => {
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.type(dialog.getByLabelText("Nombres"), "Rosa");
    await user.type(dialog.getByLabelText("Apellidos"), "Mendoza");
    await user.selectOptions(dialog.getByLabelText("Género"), "F");
    await user.selectOptions(
      dialog.getByLabelText("País de nacionalidad"),
      "Perú",
    );
    await user.type(
      dialog.getByLabelText("Correo electrónico"),
      "rosa@test.pe",
    );
  };

  it("starts on Peru and can be changed to any country", async () => {
    const { dialog } = await openCreate();
    const country = dialog.getByLabelText(
      "País de Teléfono",
    ) as HTMLSelectElement;
    expect(country.selectedOptions[0].textContent).toBe("Perú (+51)");
    expect(within(country).getAllByRole("option").length).toBeGreaterThan(240);
  });

  it("stores the phone in international form, with the country chosen", async () => {
    override = (call) =>
      call.method === "POST" && call.path === "/customers"
        ? json(person(), 201)
        : undefined;
    const { user, dialog } = await openCreate();
    await fillPerson(user, dialog);
    await user.selectOptions(dialog.getByLabelText("País de Teléfono"), "CO");
    await user.type(dialog.getByLabelText("Teléfono"), "300 123 4567");
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));

    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.path === "/customers"),
      ).toBe(true),
    );
    const body = calls.find(
      (c) => c.method === "POST" && c.path === "/customers",
    )!.body;
    expect(body).toMatchObject({
      phone: "+57 300 123 4567",
      email: "rosa@test.pe",
    });
  });

  it("stores a Peruvian phone with +51 when the country was never touched", async () => {
    override = (call) =>
      call.method === "POST" && call.path === "/customers"
        ? json(person(), 201)
        : undefined;
    const { user, dialog } = await openCreate();
    await fillPerson(user, dialog);
    await user.type(dialog.getByLabelText("Teléfono"), "987654321");
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.path === "/customers"),
      ).toBe(true),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.path === "/customers")!.body,
    ).toMatchObject({ phone: "+51 987654321" });
  });

  it("asks for the phone when there is none, and says one with too few digits is not valid", async () => {
    const { user, dialog } = await openCreate();
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));
    expect(
      await dialog.findByText("El teléfono es obligatorio."),
    ).toBeVisible();

    await user.type(dialog.getByLabelText("Teléfono"), "98765");
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));
    expect(await dialog.findByText("El teléfono no es válido.")).toBeVisible();
    expect(
      calls.some((c) => c.method === "POST" && c.path === "/customers"),
    ).toBe(false);
  });

  it("shows the phone of an existing customer as its country and its number", async () => {
    customers = [person({ phone: "+57 300 123 4567" })];
    renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Lucía Quispe"));
    const dialog = within(await screen.findByRole("dialog"));
    const country = dialog.getByLabelText(
      "País de Teléfono",
    ) as HTMLSelectElement;
    expect(country.selectedOptions[0].textContent).toBe("Colombia (+57)");
    expect(dialog.getByLabelText("Teléfono")).toHaveValue("300 123 4567");
    // Nothing to save until something is changed.
    expect(
      dialog.getByRole("button", { name: "Guardar cambios" }),
    ).toBeDisabled();
  });

  it("shows a phone saved before there was a country as Peruvian, and saves nothing for it", async () => {
    renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Lucía Quispe"));
    const dialog = within(await screen.findByRole("dialog"));
    const country = dialog.getByLabelText(
      "País de Teléfono",
    ) as HTMLSelectElement;
    expect(country.selectedOptions[0].textContent).toBe("Perú (+51)");
    expect(dialog.getByLabelText("Teléfono")).toHaveValue("999111222");
    expect(
      dialog.getByRole("button", { name: "Guardar cambios" }),
    ).toBeDisabled();
  });
});

// ---- the country of a nationality ----

describe("the country of a customer", () => {
  const openCreate = async () => {
    const view = renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo cliente/ }),
    );
    return { ...view, user, dialog: within(await screen.findByRole("dialog")) };
  };
  const faceOf = (dialog: ReturnType<typeof within>, label: string) =>
    dialog
      .getByLabelText(label)
      .closest(".country-box")!
      .querySelector(".country-face")!;

  it("is chosen from a list of countries, not written, and starts without one", async () => {
    const { dialog } = await openCreate();
    const select = dialog.getByLabelText(
      "País de nacionalidad",
    ) as HTMLSelectElement;
    expect(select.tagName).toBe("SELECT");
    expect(faceOf(dialog, "País de nacionalidad")).toHaveTextContent(
      "Selecciona un país",
    );
    expect(within(select).getAllByRole("option").length).toBeGreaterThan(240);
    expect(dialog.queryByLabelText("Nacionalidad")).toBeNull();
  });

  it("is asked for as the country of nationality for a person, and as the country for an organization", async () => {
    const { user, dialog } = await openCreate();
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));
    expect(
      await dialog.findByText("Selecciona el país de nacionalidad."),
    ).toBeVisible();

    await user.selectOptions(
      dialog.getByLabelText("Tipo de cliente"),
      "embajada",
    );
    expect(dialog.queryByLabelText("País de nacionalidad")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));
    expect(await dialog.findByText("Selecciona el país.")).toBeVisible();
    expect(dialog.getByLabelText("País")).toBeVisible();
  });

  it("is saved as the country's name", async () => {
    override = (call) =>
      call.method === "POST" && call.path === "/customers"
        ? json(person(), 201)
        : undefined;
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.type(dialog.getByLabelText("Nombres"), "Rosa");
    await user.type(dialog.getByLabelText("Apellidos"), "Mendoza");
    await user.selectOptions(dialog.getByLabelText("Género"), "F");
    await user.selectOptions(
      dialog.getByLabelText("País de nacionalidad"),
      "Chile",
    );
    await user.type(dialog.getByLabelText("Teléfono"), "987654321");
    await user.type(
      dialog.getByLabelText("Correo electrónico"),
      "rosa@test.pe",
    );
    await user.click(dialog.getByRole("button", { name: "Crear cliente" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.path === "/customers"),
      ).toBe(true),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.path === "/customers")!.body,
    ).toMatchObject({ nationality: "Chile" });
  });

  it("shows what an older record was saved with, marked, and saves nothing for it", async () => {
    // person() carries "Peruana": written before there was a list.
    renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Lucía Quispe"));
    const dialog = within(await screen.findByRole("dialog"));
    expect(faceOf(dialog, "País de nacionalidad")).toHaveTextContent("Peruana");
    expect(
      within(dialog.getByLabelText("País de nacionalidad")).getByRole(
        "option",
        {
          name: "Peruana (valor anterior)",
        },
      ),
    ).toBeInTheDocument();
    expect(
      dialog.getByRole("button", { name: "Guardar cambios" }),
    ).toBeDisabled();
  });

  it("replaces the older text with a country when one is chosen", async () => {
    override = (call) =>
      call.method === "PATCH"
        ? json(person({ nationality: "Perú", version: 2 }))
        : undefined;
    renderPage("sales_manager");
    const user = userEvent.setup();
    await user.click(await screen.findByText("Lucía Quispe"));
    const dialog = within(await screen.findByRole("dialog"));
    await user.selectOptions(
      dialog.getByLabelText("País de nacionalidad"),
      "Perú",
    );
    expect(faceOf(dialog, "País de nacionalidad")).toHaveTextContent("Perú");
    await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "PATCH")).toBe(true),
    );
    expect(calls.find((c) => c.method === "PATCH")!.body).toMatchObject({
      nationality: "Perú",
    });
  });
});
