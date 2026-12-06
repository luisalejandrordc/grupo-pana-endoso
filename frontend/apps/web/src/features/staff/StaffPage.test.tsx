import { createQueryClient } from "@endosoflow/api";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmployeeProfile } from "../../shared/types";
import type { Employee } from "./api";
import { StaffPage } from "./StaffPage";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const failure = (
  status: number,
  code: string,
  message: string,
  fields?: { field: string; code: string; message: string }[],
) => json({ error: { code, message, fields } }, status);

const employee = (over: Partial<Employee> & { id: string }): Employee => ({
  documentType: "DNI",
  documentNumber: "40123000",
  firstName: "Nombre",
  lastName: "Apellido",
  nameSource: "manual",
  nationality: "Peruana",
  gender: "F",
  birthdate: "1992-04-10",
  hireDate: "2023-03-01",
  personalPhone: null,
  personalEmail: null,
  businessPhone: "+51 1 555 0100",
  businessEmail: "x@grupopana.pe",
  role: "sales_advisor",
  isActive: true,
  hasPhoto: false,
  activatedAt: "2023-03-02T10:00:00Z",
  version: 3,
  createdAt: "2023-03-01T10:00:00Z",
  updatedAt: "2023-03-01T10:00:00Z",
  ...over,
});

const diego = employee({
  id: "diego",
  firstName: "Diego",
  lastName: "Ramírez",
  role: "system_admin",
  businessEmail: "diego@grupopana.pe",
});
const ana = employee({
  id: "ana",
  firstName: "Ana",
  lastName: "Rojas",
  businessEmail: "ana@grupopana.pe",
  personalPhone: "+51 999 111 222",
});
const carlos = employee({
  id: "carlos",
  firstName: "Carlos",
  lastName: "Mendoza",
  businessEmail: "carlos@grupopana.pe",
  activatedAt: null,
});
const lucia = employee({
  id: "lucia",
  firstName: "Lucía",
  lastName: "Paredes",
  isActive: false,
  businessEmail: "lucia@grupopana.pe",
});

const admin: EmployeeProfile = {
  id: "diego",
  documentType: "DNI",
  documentNumber: "40123001",
  firstName: "Diego",
  lastName: "Ramírez",
  businessEmail: "diego@grupopana.pe",
  role: "system_admin",
  hasPhoto: false,
};

type Call = {
  method: string;
  path: string;
  params: URLSearchParams;
  body: Record<string, unknown> | null;
};
let calls: Call[] = [];
/** Answers for the calls a test cares about: key is "METHOD /path". */
let answers: Record<string, () => Response> = {};

beforeEach(() => {
  calls = [];
  answers = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      const path = url.pathname.replace("/api/v1", "");
      const method = init?.method ?? "GET";
      calls.push({
        method,
        path,
        params: url.searchParams,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      const custom = answers[`${method} ${path}`];
      if (custom) return custom();
      if (method === "GET" && path === "/employees") {
        const items = [diego, ana, carlos, lucia];
        return json({ items, page: 1, pageSize: 20, total: items.length });
      }
      return failure(404, "NOT_FOUND", `Sin respuesta para ${method} ${path}`);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const toast = vi.fn();
afterEach(() => toast.mockReset());

function setup(
  props: Partial<Parameters<typeof StaffPage>[0]> = {},
  user = admin,
) {
  const onSelfUpdated = vi.fn();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter>
        <StaffPage
          user={user}
          toast={toast}
          onSelfUpdated={onSelfUpdated}
          {...props}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), onSelfUpdated };
}

const calling = (method: string, path: string) =>
  calls.filter((c) => c.method === method && c.path === path);
const lastList = () => {
  const lists = calling("GET", "/employees");
  return lists[lists.length - 1];
};
const rowOf = async (name: string) =>
  (await screen.findByText(name)).closest("tr") as HTMLElement;

async function openRecord(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(await screen.findByRole("button", { name }));
  return within(screen.getByRole("dialog", { name: "Ficha del colaborador" }));
}

describe("StaffPage", () => {
  describe("the list", () => {
    it("shows each person's role, state and activation, and marks the signed-in administrator", async () => {
      setup();
      const ana = within(await rowOf("Ana Rojas"));
      expect(ana.getByText("Asesor")).toBeVisible();
      expect(ana.getByText("Activo")).toBeVisible();
      expect(ana.getByText("Activada")).toBeVisible();
      expect(
        within(await rowOf("Carlos Mendoza")).getByText("Pendiente"),
      ).toBeVisible();
      expect(
        within(await rowOf("Lucía Paredes")).getByText("Inactivo"),
      ).toBeVisible();
      expect(
        within(await rowOf("Diego Ramírez")).getByText("Tú"),
      ).toBeVisible();
      expect(within(await rowOf("Ana Rojas")).queryByText("Tú")).toBeNull();
    });

    it("asks the server for the search, the role, the state and the page instead of filtering itself", async () => {
      const { user } = setup();
      await screen.findByText("Ana Rojas");
      expect(lastList().params.get("page")).toBe("1");
      expect(lastList().params.get("pageSize")).toBe("20");

      await user.type(screen.getByRole("searchbox"), "ana");
      await waitFor(() => expect(lastList().params.get("q")).toBe("ana"));

      await user.selectOptions(screen.getByLabelText("Rol"), "sales_manager");
      await waitFor(() =>
        expect(lastList().params.get("role")).toBe("sales_manager"),
      );

      await user.selectOptions(screen.getByLabelText("Estado"), "inactive");
      await waitFor(() =>
        expect(lastList().params.get("status")).toBe("inactive"),
      );
    });

    it("explains an empty result, and a failure with a way to try again", async () => {
      answers["GET /employees"] = () =>
        json({ items: [], page: 1, pageSize: 20, total: 0 });
      const { user } = setup();
      expect(await screen.findByText("Aún no hay colaboradores")).toBeVisible();

      // A refusal (4xx) is final, so the error shows at once; a 5xx would be retried first.
      answers["GET /employees"] = () =>
        failure(400, "BAD_REQUEST", "La búsqueda no es válida.");
      await user.type(screen.getByRole("searchbox"), "x");
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "La búsqueda no es válida.",
      );
      expect(screen.getByRole("button", { name: /Reintentar/ })).toBeVisible();
    });

    it("is closed to anyone who is not the system administrator, and asks the server for nothing", async () => {
      setup({}, { ...admin, role: "sales_manager" });
      expect(await screen.findByText("Acceso restringido")).toBeVisible();
      expect(calling("GET", "/employees")).toHaveLength(0);
    });
  });

  describe("opening a person", () => {
    it("has no actions menu on the rows: a person is opened to be managed", async () => {
      setup();
      await screen.findByText("Ana Rojas");
      expect(screen.queryByRole("button", { name: /^Acciones de/ })).toBeNull();
      expect(screen.queryByRole("menu")).toBeNull();
    });

    it("opens the person's record from the name or from anywhere on the row", async () => {
      const { user } = setup();
      const record = await openRecord(user, "Ana Rojas");
      expect(record.getByText("Ana Rojas · DNI 40123000")).toBeVisible();
      await user.click(record.getByRole("button", { name: "Cancelar" }));

      await user.click(
        within(await rowOf("Carlos Mendoza")).getByText("Asesor"),
      );
      expect(
        screen.getByRole("dialog", { name: "Ficha del colaborador" }),
      ).toBeVisible();
    });
  });

  describe("editing", () => {
    async function openEditor(
      user: ReturnType<typeof userEvent.setup>,
      name = "Ana Rojas",
    ) {
      await user.click(await screen.findByRole("button", { name }));
      return screen.getByRole("dialog", { name: "Ficha del colaborador" });
    }

    it("starts with the person's data and nothing to save", async () => {
      const { user } = setup();
      const dialog = within(await openEditor(user));
      expect(dialog.getByLabelText("Nombres")).toHaveValue("Ana");
      expect(dialog.getByLabelText("Correo corporativo")).toHaveValue(
        "ana@grupopana.pe",
      );
      expect(dialog.getByLabelText("Teléfono personal (opcional)")).toHaveValue(
        "999 111 222",
      );
      expect(dialog.getByLabelText("Correo personal (opcional)")).toHaveValue(
        "",
      );
      expect(
        dialog.getByRole("button", { name: "Guardar cambios" }),
      ).toBeDisabled();
    });

    it("saves only what changed, with the version it started from, then closes and refreshes the list", async () => {
      answers["PATCH /employees/ana"] = () =>
        json({ ...ana, businessPhone: "+51 1 555 0199", version: 4 });
      const { user, onSelfUpdated } = setup();
      const dialog = within(await openEditor(user));
      const listCalls = calling("GET", "/employees").length;

      const phone = dialog.getByLabelText("Teléfono corporativo");
      await user.clear(phone);
      await user.type(phone, "1 555 0199");
      await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));

      await waitFor(() =>
        expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
      );
      expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
        version: 3,
        businessPhone: "+51 1 555 0199",
      });
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Colaborador actualizado",
          tone: "success",
        }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() =>
        expect(calling("GET", "/employees").length).toBeGreaterThan(listCalls),
      );
      expect(onSelfUpdated).not.toHaveBeenCalled();
    });

    it("clears a personal contact by sending it empty", async () => {
      answers["PATCH /employees/ana"] = () =>
        json({ ...ana, personalPhone: null, version: 4 });
      const { user } = setup();
      const dialog = within(await openEditor(user));
      await user.clear(dialog.getByLabelText("Teléfono personal (opcional)"));
      await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
      await waitFor(() =>
        expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
      );
      expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
        version: 3,
        personalPhone: "",
      });
    });

    it("keeps administrators from changing their own role, and refreshes the session when they save their own data", async () => {
      answers["PATCH /employees/diego"] = () =>
        json({ ...diego, businessPhone: "+51 1 555 0111", version: 4 });
      const { user, onSelfUpdated } = setup();
      const dialog = within(await openEditor(user, "Diego Ramírez"));
      expect(dialog.getByLabelText("Rol asignado")).toBeDisabled();
      expect(
        dialog.getByText("No puedes cambiar tu propio rol."),
      ).toBeVisible();

      const phone = dialog.getByLabelText("Teléfono corporativo");
      await user.clear(phone);
      await user.type(phone, "1 555 0111");
      await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
      await waitFor(() => expect(onSelfUpdated).toHaveBeenCalledOnce());
    });

    it("puts the server's field problems next to the fields and stays open", async () => {
      answers["PATCH /employees/ana"] = () =>
        failure(422, "VALIDATION_FAILED", "Revisa los datos.", [
          {
            field: "businessEmail",
            code: "DUPLICATE",
            message: "Ya existe una cuenta con este correo.",
          },
        ]);
      const { user } = setup();
      const dialog = within(await openEditor(user));
      const email = dialog.getByLabelText("Correo corporativo");
      await user.clear(email);
      await user.type(email, "otro@grupopana.pe");
      await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));

      expect(
        await dialog.findByText("Ya existe una cuenta con este correo."),
      ).toBeVisible();
      expect(email).toHaveAccessibleDescription(
        "Ya existe una cuenta con este correo.",
      );
      // The banner and the field's own message are both announced.
      expect(
        dialog.getAllByRole("alert").map((alert) => alert.textContent),
      ).toEqual(
        expect.arrayContaining([expect.stringContaining("Revisa los datos.")]),
      );
      expect(toast).not.toHaveBeenCalled();
    });

    it("when someone else saved first, says so and offers the current data, then saves against the new version", async () => {
      answers["PATCH /employees/ana"] = () =>
        failure(409, "VERSION_CONFLICT", "El registro cambió.");
      answers["GET /employees/ana"] = () =>
        json({ ...ana, businessPhone: "+51 1 555 0777", version: 5 });
      const { user } = setup();
      const dialog = within(await openEditor(user));

      const first = dialog.getByLabelText("Nombres");
      await user.clear(first);
      await user.type(first, "Anita");
      await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));

      expect(await dialog.findByRole("alert")).toHaveTextContent(
        "Otra persona modificó a este colaborador",
      );
      expect(
        dialog.getByRole("button", { name: "Guardar cambios" }),
      ).toBeDisabled();

      await user.click(
        dialog.getByRole("button", { name: "Cargar datos actuales" }),
      );
      await waitFor(() =>
        expect(dialog.getByLabelText("Teléfono corporativo")).toHaveValue(
          "1 555 0777",
        ),
      );
      expect(dialog.getByLabelText("Nombres")).toHaveValue("Ana");
      expect(dialog.queryByRole("alert")).toBeNull();

      answers["PATCH /employees/ana"] = () =>
        json({ ...ana, firstName: "Anita", version: 6 });
      await user.clear(dialog.getByLabelText("Nombres"));
      await user.type(dialog.getByLabelText("Nombres"), "Anita");
      await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
      await waitFor(() =>
        expect(calling("PATCH", "/employees/ana")).toHaveLength(2),
      );
      expect(calling("PATCH", "/employees/ana")[1].body).toEqual({
        version: 5,
        firstName: "Anita",
      });
    });
  });

  describe("the administrative actions at the end of the record", () => {
    it("offers each person only what applies to them", async () => {
      const { user } = setup();

      let record = await openRecord(user, "Ana Rojas");
      expect(record.getByText("Desactivar colaborador")).toBeVisible();
      expect(record.getByText("Eliminar colaborador")).toBeVisible();
      expect(record.queryByText("Reenviar activación")).toBeNull();
      expect(record.queryByText("Reactivar colaborador")).toBeNull();
      await user.click(record.getByRole("button", { name: "Cancelar" }));

      record = await openRecord(user, "Carlos Mendoza");
      expect(record.getByText("Reenviar activación")).toBeVisible();
      expect(record.getByText("Desactivar colaborador")).toBeVisible();
      expect(record.getByText("Eliminar colaborador")).toBeVisible();
      await user.click(record.getByRole("button", { name: "Cancelar" }));

      record = await openRecord(user, "Lucía Paredes");
      expect(record.getByText("Reactivar colaborador")).toBeVisible();
      expect(record.getByText("Eliminar colaborador")).toBeVisible();
      expect(record.queryByText("Reenviar activación")).toBeNull();
      expect(record.queryByText("Desactivar colaborador")).toBeNull();
    });

    it("never lets administrators deactivate or delete themselves", async () => {
      const { user } = setup();
      const record = await openRecord(user, "Diego Ramírez");
      expect(record.queryByText("Desactivar colaborador")).toBeNull();
      expect(record.queryByText("Eliminar colaborador")).toBeNull();
      expect(record.queryByText("Reenviar activación")).toBeNull();
    });

    describe("deactivating", () => {
      it("asks first, and does nothing if the person backs out", async () => {
        const { user } = setup();
        const record = await openRecord(user, "Ana Rojas");
        await user.click(record.getByRole("button", { name: "Desactivar" }));

        const confirm = within(
          screen.getByRole("dialog", { name: "Desactivar colaborador" }),
        );
        expect(confirm.getByText("Ana Rojas")).toBeVisible();
        expect(
          confirm.getByText(/se cierran sus sesiones activas/),
        ).toBeVisible();
        await user.click(confirm.getByRole("button", { name: "Cancelar" }));

        expect(
          screen.queryByRole("dialog", { name: "Desactivar colaborador" }),
        ).toBeNull();
        expect(
          screen.getByRole("dialog", { name: "Ficha del colaborador" }),
        ).toBeVisible();
        expect(calling("POST", "/employees/ana/deactivate")).toHaveLength(0);
      });

      it("deactivates on confirmation, says so, refreshes the list and leaves the record open showing the new state", async () => {
        answers["POST /employees/ana/deactivate"] = () =>
          json({ ...ana, isActive: false, version: 4 });
        const { user } = setup();
        const record = await openRecord(user, "Ana Rojas");
        const listCalls = calling("GET", "/employees").length;
        await user.click(record.getByRole("button", { name: "Desactivar" }));
        await user.click(
          within(
            screen.getByRole("dialog", { name: "Desactivar colaborador" }),
          ).getByRole("button", { name: "Desactivar" }),
        );

        await waitFor(() =>
          expect(
            screen.queryByRole("dialog", { name: "Desactivar colaborador" }),
          ).toBeNull(),
        );
        expect(calling("POST", "/employees/ana/deactivate")).toHaveLength(1);
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Colaborador desactivado",
            message: "Ana Rojas ya no puede iniciar sesión.",
          }),
        );
        expect(record.getByText("Inactivo")).toBeVisible();
        expect(record.getByText("Reactivar colaborador")).toBeVisible();
        expect(record.queryByText("Desactivar colaborador")).toBeNull();
        await waitFor(() =>
          expect(calling("GET", "/employees").length).toBeGreaterThan(
            listCalls,
          ),
        );
      });

      it("keeps what was typed in the record, and saves it against the new version", async () => {
        answers["POST /employees/ana/deactivate"] = () =>
          json({ ...ana, isActive: false, version: 4 });
        answers["PATCH /employees/ana"] = () =>
          json({
            ...ana,
            isActive: false,
            businessPhone: "+51 1 555 0199",
            version: 5,
          });
        const { user } = setup();
        const record = await openRecord(user, "Ana Rojas");
        const phone = record.getByLabelText("Teléfono corporativo");
        await user.clear(phone);
        await user.type(phone, "1 555 0199");

        await user.click(record.getByRole("button", { name: "Desactivar" }));
        await user.click(
          within(
            screen.getByRole("dialog", { name: "Desactivar colaborador" }),
          ).getByRole("button", { name: "Desactivar" }),
        );
        await waitFor(() => expect(record.getByText("Inactivo")).toBeVisible());
        expect(phone).toHaveValue("1 555 0199");

        await user.click(
          record.getByRole("button", { name: "Guardar cambios" }),
        );
        await waitFor(() =>
          expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
        );
        expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
          version: 4,
          businessPhone: "+51 1 555 0199",
        });
      });

      it("when the server refuses, says why inside the dialog and stays open", async () => {
        answers["POST /employees/ana/deactivate"] = () =>
          failure(
            409,
            "CONFLICT",
            "No se puede desactivar al último administrador.",
          );
        const { user } = setup();
        const record = await openRecord(user, "Ana Rojas");
        await user.click(record.getByRole("button", { name: "Desactivar" }));
        const confirm = within(
          screen.getByRole("dialog", { name: "Desactivar colaborador" }),
        );
        await user.click(confirm.getByRole("button", { name: "Desactivar" }));

        expect(await confirm.findByRole("alert")).toHaveTextContent(
          "No se puede desactivar al último administrador.",
        );
        expect(toast).not.toHaveBeenCalled();
      });

      it("closes only the confirmation on Escape, leaving the record and what was typed in it", async () => {
        const { user } = setup();
        const record = await openRecord(user, "Ana Rojas");
        await user.type(record.getByLabelText("Nombres"), "ita");
        await user.click(record.getByRole("button", { name: "Desactivar" }));
        expect(
          screen.getByRole("dialog", { name: "Desactivar colaborador" }),
        ).toBeVisible();

        await user.keyboard("{Escape}");
        expect(
          screen.queryByRole("dialog", { name: "Desactivar colaborador" }),
        ).toBeNull();
        expect(
          screen.getByRole("dialog", { name: "Ficha del colaborador" }),
        ).toBeVisible();
        expect(record.getByLabelText("Nombres")).toHaveValue("Anaita");
      });
    });

    describe("reactivating", () => {
      it("reactivates an inactive person after a confirmation, and the record shows it", async () => {
        answers["POST /employees/lucia/reactivate"] = () =>
          json({ ...lucia, isActive: true, version: 4 });
        const { user } = setup();
        const record = await openRecord(user, "Lucía Paredes");
        await user.click(record.getByRole("button", { name: "Reactivar" }));
        const confirm = within(
          screen.getByRole("dialog", { name: "Reactivar colaborador" }),
        );
        await user.click(confirm.getByRole("button", { name: "Reactivar" }));

        await waitFor(() =>
          expect(calling("POST", "/employees/lucia/reactivate")).toHaveLength(
            1,
          ),
        );
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Colaborador reactivado",
            tone: "success",
          }),
        );
        await waitFor(() =>
          expect(record.getByText("Desactivar colaborador")).toBeVisible(),
        );
        expect(record.queryByText("Reactivar colaborador")).toBeNull();
      });
    });

    describe("resending the activation link", () => {
      it("resends it and says where it went", async () => {
        answers["POST /employees/carlos/resend-activation"] = () =>
          json({ status: "accepted" }, 202);
        const { user } = setup();
        const record = await openRecord(user, "Carlos Mendoza");
        await user.click(
          record.getByRole("button", { name: "Reenviar enlace" }),
        );
        await waitFor(() =>
          expect(
            calling("POST", "/employees/carlos/resend-activation"),
          ).toHaveLength(1),
        );
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Enlace de activación enviado",
            message: "Se envió a carlos@grupopana.pe.",
          }),
        );
        // the record stays open: sending a link is not the end of managing a person
        expect(
          screen.getByRole("dialog", { name: "Ficha del colaborador" }),
        ).toBeVisible();
      });

      it("reports a refusal as an error notification", async () => {
        answers["POST /employees/carlos/resend-activation"] = () =>
          failure(409, "CONFLICT", "Esta cuenta ya fue activada.");
        const { user } = setup();
        const record = await openRecord(user, "Carlos Mendoza");
        await user.click(
          record.getByRole("button", { name: "Reenviar enlace" }),
        );
        await waitFor(() =>
          expect(toast).toHaveBeenCalledWith({
            title: "No se pudo reenviar la activación",
            message: "Esta cuenta ya fue activada.",
            tone: "error",
          }),
        );
      });
    });

    describe("deleting", () => {
      async function openDelete(user: ReturnType<typeof userEvent.setup>) {
        const record = await openRecord(user, "Ana Rojas");
        await user.click(record.getByRole("button", { name: "Eliminar…" }));
        return within(
          screen.getByRole("dialog", { name: "Eliminar colaborador" }),
        );
      }

      it("says what it means, and will not go on without a reason", async () => {
        const { user } = setup();
        const confirm = await openDelete(user);
        expect(
          confirm.getByText(/nunca inició sesión ni realizó acciones/),
        ).toBeVisible();
        await user.click(
          confirm.getByRole("button", { name: "Eliminar definitivamente" }),
        );
        expect(
          await confirm.findByText("Escribe el motivo de la eliminación."),
        ).toBeVisible();
        expect(calling("DELETE", "/employees/ana")).toHaveLength(0);
      });

      it("deletes with the reason, says so, closes both windows and refreshes the list", async () => {
        answers["DELETE /employees/ana"] = () =>
          new Response(null, { status: 204 });
        const { user } = setup();
        const confirm = await openDelete(user);
        const listCalls = calling("GET", "/employees").length;
        await user.type(
          confirm.getByLabelText("Motivo"),
          "  cuenta creada por error ",
        );
        await user.click(
          confirm.getByRole("button", { name: "Eliminar definitivamente" }),
        );

        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(calling("DELETE", "/employees/ana")).toHaveLength(1);
        expect(
          calling("DELETE", "/employees/ana")[0].params.get("reason"),
        ).toBe("cuenta creada por error");
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Colaborador eliminado",
            tone: "success",
          }),
        );
        await waitFor(() =>
          expect(calling("GET", "/employees").length).toBeGreaterThan(
            listCalls,
          ),
        );
      });

      it("for someone with history, says they cannot be deleted and points to deactivating", async () => {
        answers["DELETE /employees/ana"] = () =>
          failure(409, "CONFLICT", "El colaborador tiene historial.");
        const { user } = setup();
        const confirm = await openDelete(user);
        await user.type(confirm.getByLabelText("Motivo"), "duplicado");
        await user.click(
          confirm.getByRole("button", { name: "Eliminar definitivamente" }),
        );

        expect(
          await confirm.findByText(
            /ya tiene historial y no puede eliminarse. Desactívalo en su lugar/,
          ),
        ).toBeVisible();
        expect(
          screen.getByRole("dialog", { name: "Eliminar colaborador" }),
        ).toBeVisible();
        expect(toast).not.toHaveBeenCalled();
      });
    });
  });

  describe("creating", () => {
    it("sends the new person's data, trimmed, and says whether the link went out", async () => {
      answers["POST /employees"] = () =>
        json(
          {
            employee: employee({
              id: "nuevo",
              firstName: "Luis",
              lastName: "Quispe",
            }),
            activationLinkIssued: true,
          },
          201,
        );
      const { user } = setup();
      await user.click(
        await screen.findByRole("button", { name: /Nuevo colaborador/ }),
      );
      const dialog = within(
        screen.getByRole("dialog", { name: "Nuevo colaborador" }),
      );

      await user.type(
        dialog.getByLabelText("Número de documento"),
        " 45871236 ",
      );
      await user.type(dialog.getByLabelText("Nombres"), "Luis");
      await user.type(dialog.getByLabelText("Apellidos"), "Quispe");
      fireEvent.change(dialog.getByLabelText("Fecha de nacimiento"), {
        target: { value: "1990-01-01" },
      });
      fireEvent.change(dialog.getByLabelText("Fecha de contratación"), {
        target: { value: "2024-02-01" },
      });
      await user.type(
        dialog.getByLabelText("Teléfono corporativo"),
        "1 555 0100",
      );
      await user.type(
        dialog.getByLabelText("Correo corporativo"),
        "luis@grupopana.pe",
      );
      await user.click(
        dialog.getByRole("button", { name: "Crear colaborador" }),
      );

      await waitFor(() =>
        expect(calling("POST", "/employees")).toHaveLength(1),
      );
      expect(calling("POST", "/employees")[0].body).toMatchObject({
        documentType: "DNI",
        documentNumber: "45871236",
        firstName: "Luis",
        lastName: "Quispe",
        birthdate: "1990-01-01",
        hireDate: "2024-02-01",
        businessEmail: "luis@grupopana.pe",
        role: "sales_advisor",
      });
      expect(calling("POST", "/employees")[0].body).not.toHaveProperty(
        "personalEmail",
      );
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Colaborador creado",
          message: "Se emitió el enlace de activación.",
        }),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });
  });
});

describe("StaffPage: filling a new person's name from their DNI", () => {
  const found = {
    documentType: "DNI",
    documentNumber: "45871236",
    source: "provider",
    firstName: "LUIS ALBERTO",
    lastName: "QUISPE HUAMÁN",
  };

  async function openCreate() {
    const { user } = setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo colaborador/ }),
    );
    return {
      user,
      dialog: within(screen.getByRole("dialog", { name: "Nuevo colaborador" })),
    };
  }

  const consult = (dialog: ReturnType<typeof within>) =>
    dialog.getByRole("button", { name: /Consultar RENIEC/ });

  it("shows the lookup as an icon, in the row of the document, for a DNI only", async () => {
    const { user, dialog } = await openCreate();
    const button = consult(dialog);
    // An icon and nothing else: the words are its name and its tooltip.
    expect(button).toHaveTextContent("");
    expect(button).toHaveAttribute("title", "Consultar RENIEC y autocompletar");
    expect(button.querySelector("svg")).not.toBeNull();
    const row = button.closest(".document-row") as HTMLElement;
    expect(within(row).getByLabelText("Tipo de documento")).toBeVisible();
    expect(within(row).getByLabelText("Número de documento")).toBeVisible();

    for (const other of ["CE", "PAS"]) {
      await user.selectOptions(
        dialog.getByLabelText("Tipo de documento"),
        other,
      );
      expect(
        dialog.queryByRole("button", { name: /Consultar RENIEC/ }),
      ).toBeNull();
      expect(row).not.toHaveClass("has-lookup");
    }
    await user.selectOptions(dialog.getByLabelText("Tipo de documento"), "DNI");
    expect(consult(dialog)).toBeVisible();
    expect(row).toHaveClass("has-lookup");
  });

  it("says a DNI needs eight digits instead of asking the server", async () => {
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "4587");
    await user.click(consult(dialog));
    expect(
      await dialog.findByText("Ingresa un DNI de 8 dígitos para consultarlo."),
    ).toBeVisible();
    expect(calling("GET", "/lookups/identity")).toHaveLength(0);
  });

  it("turns the icon into a spinner while it asks, and back when it answers", async () => {
    let answer!: (response: Response) => void;
    answers["GET /lookups/identity"] = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      }) as unknown as Response;
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.click(consult(dialog));

    const busy = await dialog.findByRole("button", { name: "Consultando…" });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy.querySelector(".spinner")).not.toBeNull();

    answer(json(found));
    expect(await dialog.findByDisplayValue("LUIS ALBERTO")).toBeVisible();
    expect(consult(dialog)).toBeEnabled();
    expect(consult(dialog).querySelector(".spinner")).toBeNull();
  });

  it("fills the names, locks them, and creates the person with the name marked as looked up", async () => {
    answers["GET /lookups/identity"] = () => json(found);
    answers["POST /employees"] = () =>
      json(
        { employee: employee({ id: "nuevo" }), activationLinkIssued: true },
        201,
      );
    const { user, dialog } = await openCreate();

    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.click(consult(dialog));

    expect(await dialog.findByDisplayValue("LUIS ALBERTO")).toBeVisible();
    expect(dialog.getByDisplayValue("QUISPE HUAMÁN")).toBeVisible();
    expect(dialog.getByLabelText("Nombres")).toHaveAttribute("readonly");
    expect(dialog.getByLabelText("Apellidos")).toHaveAttribute("readonly");
    expect(dialog.getByText(/Nombre obtenido de RENIEC/)).toBeVisible();
    expect(dialog.getByText(/Obtenido de RENIEC\./)).toBeVisible();
    // Asked with the document, once.
    expect(calling("GET", "/lookups/identity")).toHaveLength(1);
    expect(
      calling("GET", "/lookups/identity")[0].params.get("documentType"),
    ).toBe("DNI");
    expect(
      calling("GET", "/lookups/identity")[0].params.get("documentNumber"),
    ).toBe("45871236");

    fireEvent.change(dialog.getByLabelText("Fecha de nacimiento"), {
      target: { value: "1990-01-01" },
    });
    fireEvent.change(dialog.getByLabelText("Fecha de contratación"), {
      target: { value: "2024-02-01" },
    });
    await user.type(
      dialog.getByLabelText("Teléfono corporativo"),
      "1 555 0100",
    );
    await user.type(
      dialog.getByLabelText("Correo corporativo"),
      "luis@grupopana.pe",
    );
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));

    await waitFor(() => expect(calling("POST", "/employees")).toHaveLength(1));
    expect(calling("POST", "/employees")[0].body).toMatchObject({
      documentNumber: "45871236",
      firstName: "LUIS ALBERTO",
      lastName: "QUISPE HUAMÁN",
      nameSource: "looked_up",
    });
  });

  it("sends a typed name as manual", async () => {
    answers["POST /employees"] = () =>
      json(
        { employee: employee({ id: "nuevo" }), activationLinkIssued: true },
        201,
      );
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.type(dialog.getByLabelText("Nombres"), "Luis");
    await user.type(dialog.getByLabelText("Apellidos"), "Quispe");
    fireEvent.change(dialog.getByLabelText("Fecha de nacimiento"), {
      target: { value: "1990-01-01" },
    });
    fireEvent.change(dialog.getByLabelText("Fecha de contratación"), {
      target: { value: "2024-02-01" },
    });
    await user.type(
      dialog.getByLabelText("Teléfono corporativo"),
      "1 555 0100",
    );
    await user.type(
      dialog.getByLabelText("Correo corporativo"),
      "luis@grupopana.pe",
    );
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));
    await waitFor(() => expect(calling("POST", "/employees")).toHaveLength(1));
    expect(calling("POST", "/employees")[0].body).toMatchObject({
      nameSource: "manual",
    });
  });

  it("when the lookup fails, says why and leaves the names to be typed", async () => {
    answers["GET /lookups/identity"] = () =>
      failure(
        429,
        "LOOKUP_RATE_LIMITED",
        "Hiciste demasiadas consultas. Espera un momento.",
      );
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.click(consult(dialog));

    // The shared lookup shows the server's own message; the names stay open to be typed (checked below).
    expect(
      await dialog.findByText(
        "Hiciste demasiadas consultas. Espera un momento.",
      ),
    ).toBeVisible();
    expect(dialog.getByLabelText("Nombres")).not.toHaveAttribute("readonly");
    await user.type(dialog.getByLabelText("Nombres"), "Luis");
    expect(dialog.getByLabelText("Nombres")).toHaveValue("Luis");
    // The button stays, to try again.
    expect(consult(dialog)).toBeEnabled();
  });

  it("clears the looked-up names when the document changes, since they belonged to the old one", async () => {
    answers["GET /lookups/identity"] = () => json(found);
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.click(consult(dialog));
    await dialog.findByDisplayValue("LUIS ALBERTO");

    await user.type(dialog.getByLabelText("Número de documento"), "0");
    expect(dialog.getByLabelText("Nombres")).toHaveValue("");
    expect(dialog.getByLabelText("Apellidos")).toHaveValue("");
    expect(dialog.getByLabelText("Nombres")).not.toHaveAttribute("readonly");
    expect(dialog.queryByText(/Nombre obtenido de RENIEC/)).toBeNull();
  });

  it("unlocks the names on 'Editar manualmente', keeping them to correct", async () => {
    answers["GET /lookups/identity"] = () => json(found);
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.click(consult(dialog));
    await dialog.findByDisplayValue("LUIS ALBERTO");

    await user.click(
      dialog.getByRole("button", { name: "Editar manualmente" }),
    );
    expect(dialog.getByLabelText("Nombres")).not.toHaveAttribute("readonly");
    expect(dialog.getByLabelText("Nombres")).toHaveValue("LUIS ALBERTO");
  });
});

describe("StaffPage: hearing that the person exists before filling the form", () => {
  const rosa = employee({
    id: "rosa",
    firstName: "Rosa",
    lastName: "Mendoza",
    documentNumber: "45871236",
  });
  const listing =
    (...items: Employee[]) =>
    () =>
      json({ items, page: 1, pageSize: 20, total: items.length });
  const searches = () =>
    calling("GET", "/employees").filter((c) => c.params.has("q"));

  async function openCreate() {
    const { user } = setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo colaborador/ }),
    );
    return {
      user,
      dialog: within(screen.getByRole("dialog", { name: "Nuevo colaborador" })),
    };
  }
  const typeNumber = async (
    user: ReturnType<typeof userEvent.setup>,
    dialog: ReturnType<typeof within>,
    value: string,
  ) => {
    const box = dialog.getByLabelText("Número de documento");
    await user.clear(box);
    await user.type(box, value);
  };

  it("says so by itself, with no button pressed, and does not allow creating them again", async () => {
    answers["GET /employees"] = listing(diego, rosa);
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    expect(await dialog.findByText("Rosa Mendoza.")).toBeVisible();
    expect(
      dialog.getByText("Este colaborador ya está registrado:"),
    ).toBeVisible();
    expect(
      dialog.getByRole("button", { name: "Crear colaborador" }),
    ).toBeDisabled();
    // Asked for by the document, to the same list the page uses.
    expect(searches().some((c) => c.params.get("q") === "45871236")).toBe(true);
  });

  it("says so for every type of document an employee can have", async () => {
    const { user, dialog } = await openCreate();
    for (const [type, number] of [
      ["CE", "001234567"],
      ["PAS", "AB123456"],
    ] as const) {
      answers["GET /employees"] = listing(
        employee({
          id: `p-${type}`,
          firstName: "Rosa",
          lastName: "Mendoza",
          documentType: type,
          documentNumber: number,
        }),
      );
      await user.selectOptions(
        dialog.getByLabelText("Tipo de documento"),
        type,
      );
      await typeNumber(user, dialog, number);
      expect(await dialog.findByText("Rosa Mendoza.")).toBeVisible();
    }
  });

  it("only counts the same type and the same number, not one that merely starts the same", async () => {
    answers["GET /employees"] = listing(
      // The list matches the start of a number: a longer one and another type come back too.
      employee({
        id: "a",
        firstName: "Otra",
        documentNumber: "458712360",
        documentType: "CE",
      }),
      employee({
        id: "b",
        firstName: "Otro",
        documentNumber: "45871236",
        documentType: "PAS",
      }),
    );
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await waitFor(() => expect(searches().length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(dialog.queryByText(/ya está registrado/)).toBeNull();
    expect(
      dialog.getByRole("button", { name: "Crear colaborador" }),
    ).not.toBeDisabled();
  });

  it("also finds a person who is inactive", async () => {
    answers["GET /employees"] = listing(
      employee({
        id: "rosa",
        firstName: "Rosa",
        lastName: "Mendoza",
        documentNumber: "45871236",
        isActive: false,
      }),
    );
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    expect(await dialog.findByText("Rosa Mendoza.")).toBeVisible();
    expect(
      calling("GET", "/employees").some(
        (c) => c.params.get("status") === "active",
      ),
    ).toBe(false);
  });

  it("opens the record of the person who exists", async () => {
    answers["GET /employees"] = listing(diego, rosa);
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await user.click(
      await dialog.findByRole("button", { name: "Abrir ficha" }),
    );
    const record = within(
      await screen.findByRole("dialog", { name: "Ficha del colaborador" }),
    );
    expect(record.getByDisplayValue("Rosa")).toBeVisible();
    expect(
      screen.queryByRole("dialog", { name: "Nuevo colaborador" }),
    ).toBeNull();
  });

  it("does not ask while the document is not valid, and asks once when it is", async () => {
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "4587123");
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(searches()).toHaveLength(0);
    await user.type(dialog.getByLabelText("Número de documento"), "6");
    await waitFor(() => expect(searches()).toHaveLength(1));
  });

  it("says nothing when the document is free", async () => {
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await waitFor(() => expect(searches()).toHaveLength(1));
    expect(dialog.queryByText(/ya está registrado/)).toBeNull();
    expect(
      dialog.getByRole("button", { name: "Crear colaborador" }),
    ).not.toBeDisabled();
  });

  it("says when it could not check, without blocking", async () => {
    const { user, dialog } = await openCreate();
    answers["GET /employees"] = () =>
      failure(503, "UNAVAILABLE", "El servicio no está disponible.");
    await typeNumber(user, dialog, "45871236");
    expect(
      await dialog.findByText(
        /El servicio no está disponible.*se validará al guardar/,
        {},
        { timeout: 4000 },
      ),
    ).toBeVisible();
  });

  it("does not go on to RENIEC when the icon is pressed for a person who exists", async () => {
    answers["GET /employees"] = listing(rosa);
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await dialog.findByText("Rosa Mendoza.");
    await user.click(dialog.getByRole("button", { name: /Consultar RENIEC/ }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calling("GET", "/lookups/identity")).toHaveLength(0);
    expect(searches()).toHaveLength(1);
  });

  it("reuses the answer for a free document when the icon is pressed", async () => {
    answers["GET /lookups/identity"] = () =>
      json({
        documentType: "DNI",
        documentNumber: "45871236",
        source: "provider",
        firstName: "LUIS ALBERTO",
        lastName: "QUISPE HUAMÁN",
      });
    const { user, dialog } = await openCreate();
    await typeNumber(user, dialog, "45871236");
    await waitFor(() => expect(searches()).toHaveLength(1));
    await user.click(dialog.getByRole("button", { name: /Consultar RENIEC/ }));
    expect(await dialog.findByDisplayValue("LUIS ALBERTO")).toBeVisible();
    expect(searches()).toHaveLength(1);
  });

  it("does not check the person whose record is open", async () => {
    answers["GET /employees"] = listing(diego, ana);
    const { user } = setup();
    await user.click(await screen.findByText("Ana Rojas"));
    await screen.findByRole("dialog", { name: "Ficha del colaborador" });
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(searches()).toHaveLength(0);
  });
});

describe("StaffPage: the phones, with their country", () => {
  async function openCreate() {
    const { user } = setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo colaborador/ }),
    );
    return {
      user,
      dialog: within(screen.getByRole("dialog", { name: "Nuevo colaborador" })),
    };
  }
  async function fillPerson(
    user: ReturnType<typeof userEvent.setup>,
    dialog: ReturnType<typeof within>,
  ) {
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.type(dialog.getByLabelText("Nombres"), "Luis");
    await user.type(dialog.getByLabelText("Apellidos"), "Quispe");
    fireEvent.change(dialog.getByLabelText("Fecha de nacimiento"), {
      target: { value: "1990-01-01" },
    });
    fireEvent.change(dialog.getByLabelText("Fecha de contratación"), {
      target: { value: "2024-02-01" },
    });
    await user.type(
      dialog.getByLabelText("Correo corporativo"),
      "luis@grupopana.pe",
    );
  }
  const created = () =>
    json(
      { employee: employee({ id: "nuevo" }), activationLinkIssued: true },
      201,
    );
  const sent = () =>
    calling("POST", "/employees")[0].body as Record<string, unknown>;

  it("starts both phones on Peru, +51", async () => {
    const { dialog } = await openCreate();
    for (const label of [
      "Teléfono corporativo",
      "Teléfono personal (opcional)",
    ]) {
      const country = dialog.getByLabelText(
        `País de ${label}`,
      ) as HTMLSelectElement;
      expect(country.selectedOptions[0].textContent).toBe("Perú (+51)");
      expect(within(country).getAllByRole("option").length).toBeGreaterThan(
        240,
      );
    }
  });

  it("stores each phone with its own country, and the optional one only when given", async () => {
    answers["POST /employees"] = created;
    const { user, dialog } = await openCreate();
    await fillPerson(user, dialog);
    await user.type(
      dialog.getByLabelText("Teléfono corporativo"),
      "1 555 0100",
    );
    await user.selectOptions(
      dialog.getByLabelText("País de Teléfono personal (opcional)"),
      "CO",
    );
    await user.type(
      dialog.getByLabelText("Teléfono personal (opcional)"),
      "300 123 4567",
    );
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));

    await waitFor(() => expect(calling("POST", "/employees")).toHaveLength(1));
    expect(sent()).toMatchObject({
      businessPhone: "+51 1 555 0100",
      personalPhone: "+57 300 123 4567",
    });
  });

  it("sends no personal phone when none was typed, even if a country was chosen", async () => {
    answers["POST /employees"] = created;
    const { user, dialog } = await openCreate();
    await fillPerson(user, dialog);
    await user.type(dialog.getByLabelText("Teléfono corporativo"), "987654321");
    await user.selectOptions(
      dialog.getByLabelText("País de Teléfono personal (opcional)"),
      "US",
    );
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));
    await waitFor(() => expect(calling("POST", "/employees")).toHaveLength(1));
    expect(sent().businessPhone).toBe("+51 987654321");
    expect(sent()).not.toHaveProperty("personalPhone");
  });

  it("says a phone with too few digits is not valid, next to it, without sending anything", async () => {
    const { user, dialog } = await openCreate();
    await fillPerson(user, dialog);
    await user.type(dialog.getByLabelText("Teléfono corporativo"), "12345");
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));
    expect(await dialog.findByText("El teléfono no es válido.")).toBeVisible();
    expect(dialog.getByLabelText("Teléfono corporativo")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(calling("POST", "/employees")).toHaveLength(0);
  });

  it("shows each phone of a person as its country and its number", async () => {
    answers["GET /employees"] = () =>
      json({
        items: [
          employee({
            id: "ana",
            firstName: "Ana",
            lastName: "Rojas",
            businessPhone: "+34 612 345 678",
            personalPhone: "+57 300 123 4567",
          }),
        ],
        page: 1,
        pageSize: 20,
        total: 1,
      });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Ana Rojas" }));
    const dialog = within(
      screen.getByRole("dialog", { name: "Ficha del colaborador" }),
    );
    const countryOf = (label: string) =>
      (dialog.getByLabelText(`País de ${label}`) as HTMLSelectElement)
        .selectedOptions[0].textContent;
    expect(countryOf("Teléfono corporativo")).toBe("España (+34)");
    expect(dialog.getByLabelText("Teléfono corporativo")).toHaveValue(
      "612 345 678",
    );
    expect(countryOf("Teléfono personal (opcional)")).toBe("Colombia (+57)");
    expect(dialog.getByLabelText("Teléfono personal (opcional)")).toHaveValue(
      "300 123 4567",
    );
    expect(
      dialog.getByRole("button", { name: "Guardar cambios" }),
    ).toBeDisabled();
  });

  it("saves a changed country with the same number", async () => {
    answers["PATCH /employees/ana"] = () => json({ ...ana, version: 4 });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Ana Rojas" }));
    const dialog = within(
      screen.getByRole("dialog", { name: "Ficha del colaborador" }),
    );
    await user.selectOptions(
      dialog.getByLabelText("País de Teléfono corporativo"),
      "CO",
    );
    await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
    );
    expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
      version: 3,
      businessPhone: "+57 1 555 0100",
    });
  });

  it("does not stop saving something else because of a phone saved the old way", async () => {
    const old = employee({
      id: "ana",
      firstName: "Ana",
      lastName: "Rojas",
      businessPhone: "(01) 555-0100",
      personalPhone: "98765",
    });
    answers["GET /employees"] = () =>
      json({ items: [old], page: 1, pageSize: 20, total: 1 });
    answers["PATCH /employees/ana"] = () =>
      json({ ...old, firstName: "Anita", version: 4 });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Ana Rojas" }));
    const dialog = within(
      screen.getByRole("dialog", { name: "Ficha del colaborador" }),
    );
    expect(dialog.getByLabelText("Teléfono corporativo")).toHaveValue(
      "(01) 555-0100",
    );
    await user.clear(dialog.getByLabelText("Nombres"));
    await user.type(dialog.getByLabelText("Nombres"), "Anita");
    await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
    );
    expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
      version: 3,
      firstName: "Anita",
    });
  });
});

describe("StaffPage: the country of nationality", () => {
  async function openCreate() {
    const { user } = setup();
    await user.click(
      await screen.findByRole("button", { name: /Nuevo colaborador/ }),
    );
    return {
      user,
      dialog: within(screen.getByRole("dialog", { name: "Nuevo colaborador" })),
    };
  }
  const faceOf = (dialog: ReturnType<typeof within>) =>
    dialog
      .getByLabelText("País de nacionalidad")
      .closest(".country-box")!
      .querySelector(".country-face")!;

  it("is chosen from the list, and starts on Peru, where the company is", async () => {
    const { dialog } = await openCreate();
    const select = dialog.getByLabelText(
      "País de nacionalidad",
    ) as HTMLSelectElement;
    expect(select.tagName).toBe("SELECT");
    expect(select).toBeRequired();
    expect(faceOf(dialog)).toHaveTextContent("Perú");
    expect(within(select).getAllByRole("option").length).toBeGreaterThan(240);
    expect(dialog.queryByLabelText("Nacionalidad")).toBeNull();
  });

  it("is saved as the country's name", async () => {
    answers["POST /employees"] = () =>
      json(
        { employee: employee({ id: "nuevo" }), activationLinkIssued: true },
        201,
      );
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.type(dialog.getByLabelText("Nombres"), "Luis");
    await user.type(dialog.getByLabelText("Apellidos"), "Quispe");
    await user.selectOptions(
      dialog.getByLabelText("País de nacionalidad"),
      "Colombia",
    );
    fireEvent.change(dialog.getByLabelText("Fecha de nacimiento"), {
      target: { value: "1990-01-01" },
    });
    fireEvent.change(dialog.getByLabelText("Fecha de contratación"), {
      target: { value: "2024-02-01" },
    });
    await user.type(
      dialog.getByLabelText("Teléfono corporativo"),
      "1 555 0100",
    );
    await user.type(
      dialog.getByLabelText("Correo corporativo"),
      "luis@grupopana.pe",
    );
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));
    await waitFor(() => expect(calling("POST", "/employees")).toHaveLength(1));
    expect(calling("POST", "/employees")[0].body).toMatchObject({
      nationality: "Colombia",
    });
  });

  it("is saved as Peru when nothing was changed", async () => {
    answers["POST /employees"] = () =>
      json(
        { employee: employee({ id: "nuevo" }), activationLinkIssued: true },
        201,
      );
    const { user, dialog } = await openCreate();
    await user.type(dialog.getByLabelText("Número de documento"), "45871236");
    await user.type(dialog.getByLabelText("Nombres"), "Luis");
    await user.type(dialog.getByLabelText("Apellidos"), "Quispe");
    fireEvent.change(dialog.getByLabelText("Fecha de nacimiento"), {
      target: { value: "1990-01-01" },
    });
    fireEvent.change(dialog.getByLabelText("Fecha de contratación"), {
      target: { value: "2024-02-01" },
    });
    await user.type(
      dialog.getByLabelText("Teléfono corporativo"),
      "1 555 0100",
    );
    await user.type(
      dialog.getByLabelText("Correo corporativo"),
      "luis@grupopana.pe",
    );
    await user.click(dialog.getByRole("button", { name: "Crear colaborador" }));
    await waitFor(() => expect(calling("POST", "/employees")).toHaveLength(1));
    expect(calling("POST", "/employees")[0].body).toMatchObject({
      nationality: "Perú",
    });
  });

  it("shows what an older record was saved with, marked, and does not stop saving something else", async () => {
    // The fixtures carry "Peruana": written before there was a list.
    answers["PATCH /employees/ana"] = () =>
      json({ ...ana, firstName: "Anita", version: 4 });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Ana Rojas" }));
    const dialog = within(
      screen.getByRole("dialog", { name: "Ficha del colaborador" }),
    );
    expect(faceOf(dialog)).toHaveTextContent("Peruana");
    expect(
      within(dialog.getByLabelText("País de nacionalidad")).getByRole(
        "option",
        {
          name: "Peruana (valor anterior)",
        },
      ),
    ).toBeInTheDocument();

    await user.clear(dialog.getByLabelText("Nombres"));
    await user.type(dialog.getByLabelText("Nombres"), "Anita");
    await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
    );
    expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
      version: 3,
      firstName: "Anita",
    });
  });

  it("replaces the older text with a country when one is chosen", async () => {
    answers["PATCH /employees/ana"] = () =>
      json({ ...ana, nationality: "Perú", version: 4 });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Ana Rojas" }));
    const dialog = within(
      screen.getByRole("dialog", { name: "Ficha del colaborador" }),
    );
    await user.selectOptions(
      dialog.getByLabelText("País de nacionalidad"),
      "Perú",
    );
    await user.click(dialog.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(calling("PATCH", "/employees/ana")).toHaveLength(1),
    );
    expect(calling("PATCH", "/employees/ana")[0].body).toEqual({
      version: 3,
      nationality: "Perú",
    });
  });
});
