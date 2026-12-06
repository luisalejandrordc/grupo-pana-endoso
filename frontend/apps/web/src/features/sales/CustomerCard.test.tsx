import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerCard } from "./CustomerCard";
import { json, stubApi, withProviders } from "./testSupport";

afterEach(() => vi.unstubAllGlobals());

const inSale = {
  id: "c1",
  name: "Embajada de Japón",
  documentType: "RUC",
  documentNumber: "20123456789",
  customerType: "embajada",
} as const;

/** The customer's record, with what the sale does not carry. */
const record = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  customerType: "embajada",
  documentType: "RUC",
  documentNumber: "20123456789",
  displayName: "Embajada de Japón",
  legalName: "Embajada de Japón",
  firstName: null,
  lastName: null,
  nationality: "Japón",
  phone: "+51 1 555 0100",
  email: "consulado@embajada.jp",
  contactFirstName: "Haruka",
  contactLastName: "Sato",
  contactJobTitle: "Agregada comercial",
  isActive: true,
  version: 1,
  ...over,
});

function show(answer: () => Response | Promise<Response>) {
  const requests = stubApi({ "GET /customers/c1": answer });
  render(withProviders(<CustomerCard customer={inSale} />));
  return requests;
}

describe("the customer of a sale", () => {
  it("shows the name and the document at once, before the contact arrives", () => {
    show(() => json(record()));
    expect(screen.getByRole("heading", { name: "Cliente" })).toBeVisible();
    expect(screen.getByText("Embajada de Japón")).toBeVisible();
    expect(screen.getByText("RUC 20123456789")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Cargando los datos de contacto",
    );
  });

  it("then shows how to reach them: the phone, the email and the person to ask for", async () => {
    show(() => json(record()));
    const contact = within(
      await screen.findByRole("list", { name: "Datos de contacto" }),
    );
    expect(
      contact.getByRole("link", { name: "+51 1 555 0100" }),
    ).toHaveAttribute("href", "tel:+5115550100");
    expect(
      contact.getByRole("link", { name: "consulado@embajada.jp" }),
    ).toHaveAttribute("href", "mailto:consulado@embajada.jp");
    expect(contact.getByText("Haruka Sato")).toBeVisible();
    expect(contact.getByText(/Agregada comercial/)).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the flag of the phone's country when the phone has one", async () => {
    show(() => json(record({ phone: "+57 300 123 4567" })));
    const contact = await screen.findByRole("list", {
      name: "Datos de contacto",
    });
    const flag = contact.querySelector("img.flag") as HTMLImageElement;
    expect(flag).not.toBeNull();
    expect(flag.getAttribute("src")).toContain("CO");
    expect(flag).toHaveAttribute("alt", "");
  });

  it("shows a phone saved before there was a country as it is, with a phone icon", async () => {
    show(() => json(record({ phone: "999111222" })));
    const contact = await screen.findByRole("list", {
      name: "Datos de contacto",
    });
    expect(
      within(contact).getByRole("link", { name: "999111222" }),
    ).toHaveAttribute("href", "tel:999111222");
    expect(contact.querySelector("img.flag")).toBeNull();
  });

  it("has no contact person for an individual", async () => {
    show(() =>
      json(
        record({
          customerType: "diplomatico",
          contactFirstName: null,
          contactLastName: null,
          contactJobTitle: null,
        }),
      ),
    );
    const contact = within(
      await screen.findByRole("list", { name: "Datos de contacto" }),
    );
    expect(contact.getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows only what the customer has", async () => {
    show(() =>
      json(
        record({ email: "", contactFirstName: null, contactLastName: null }),
      ),
    );
    const contact = within(
      await screen.findByRole("list", { name: "Datos de contacto" }),
    );
    expect(contact.getAllByRole("listitem")).toHaveLength(1);
    expect(contact.queryByRole("link", { name: /@/ })).toBeNull();
  });

  it("stays as it was, without an error, when the record cannot be read", async () => {
    show(() =>
      json(
        { error: { code: "CUSTOMER_NOT_FOUND", message: "No existe." } },
        404,
      ),
    );
    await screen.findByText("RUC 20123456789");
    await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(
      screen.queryByRole("list", { name: "Datos de contacto" }),
    ).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Embajada de Japón")).toBeVisible();
  });

  it("stays as it was when the customer has no contact data at all", async () => {
    show(() =>
      json(
        record({
          phone: "",
          email: "",
          contactFirstName: null,
          contactLastName: null,
          contactJobTitle: null,
        }),
      ),
    );
    await vi.waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(
      screen.queryByRole("list", { name: "Datos de contacto" }),
    ).toBeNull();
  });

  it("asks for the customer of the sale, once", async () => {
    const requests = show(() => json(record()));
    await screen.findByRole("list", { name: "Datos de contacto" });
    expect(requests.filter((r) => r.path === "/customers/c1")).toHaveLength(1);
  });
});
