import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  json,
  sale,
  SALE_ID,
  stubApi,
  task,
  withProviders,
} from "./testSupport";
import { TaskPanel } from "./TaskPanel";

afterEach(() => vi.unstubAllGlobals());

const path = (number: number) => `/sales/${SALE_ID}/tasks/${number}`;

function show(
  number: number,
  detail: ReturnType<typeof task>,
  extra: Record<string, () => Response> = {},
) {
  const requests = stubApi({
    [`GET ${path(number)}`]: () => json(detail),
    ...extra,
  });
  render(
    withProviders(<TaskPanel sale={sale()} number={number} toast={vi.fn()} />),
  );
  return requests;
}

const amount = (label: string | RegExp) =>
  screen.findByLabelText(label) as Promise<HTMLInputElement>;
/** The calculated value shown for a field (read-only). */
const calculated = (label: string) =>
  screen.getByText(label).closest("label")!.querySelector(".readonly-value")!;

describe("money fields", () => {
  it("show the amount as USD with the thousands marked, while typing, like the calculated ones", async () => {
    show(1, task());
    const user = userEvent.setup();
    const field = await amount(/Monto de accesorios/);
    expect(field).toHaveValue("");
    await user.type(field, "1500");
    expect(field).toHaveValue("USD 1,500");
    await user.type(field, ".5");
    expect(field).toHaveValue("USD 1,500.5");
    await user.tab();
    expect(field).toHaveValue("USD 1,500.50");
  });

  it("show a saved amount in the same format", async () => {
    show(1, task());
    expect(await amount(/Monto inicial a pagar a Toyota/)).toHaveValue(
      "USD 30,000.00",
    );
    expect(screen.getByLabelText(/Comisión inicial/)).toHaveValue(
      "USD 2,500.00",
    );
  });

  it("send the plain amount to the server", async () => {
    const requests = show(1, task(), {
      [`PATCH ${path(1)}/data`]: () => json(task({ version: 4 })),
    });
    const user = userEvent.setup();
    await user.type(await amount(/Monto de accesorios/), "1,234.5");
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() =>
      expect(requests.some((r) => r.method === "PATCH")).toBe(true),
    );
    expect(requests.find((r) => r.method === "PATCH")!.body).toEqual({
      version: 3,
      data: { accessoryAmount: "1234.50" },
    });
  });

  it("are not a change when typed again as the same amount", async () => {
    show(1, task());
    const user = userEvent.setup();
    const field = await amount(/Monto inicial a pagar a Toyota/);
    await user.clear(field);
    await user.type(field, "30000");
    await user.tab();
    expect(field).toHaveValue("USD 30,000.00");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });
});

describe("the quoted price", () => {
  it("is the server's value until an amount is changed", async () => {
    show(1, task());
    await amount(/Monto de accesorios/);
    expect(calculated("Precio final cotizado")).toHaveTextContent(/32,500\.00/);
  });

  it("follows the amounts as they are typed, and waits until all four are there", async () => {
    show(1, task());
    const user = userEvent.setup();
    await user.type(await amount(/Monto de accesorios/), "1500");
    // One of the four is still missing: no price yet, as the server would say.
    expect(calculated("Precio final cotizado")).toHaveTextContent("—");

    await user.type(screen.getByLabelText(/Trámite de liberación/), "1000");
    expect(calculated("Precio final cotizado")).toHaveTextContent(/35,000\.00/);

    // Changing one of them changes the price: the release fee becomes 500.
    const release = screen.getByLabelText(/Trámite de liberación/);
    await user.clear(release);
    await user.type(release, "500");
    expect(calculated("Precio final cotizado")).toHaveTextContent(/34,500\.00/);
    const toyota = screen.getByLabelText(/Monto inicial a pagar a Toyota/);
    await user.clear(toyota);
    await user.type(toyota, "28000");
    expect(calculated("Precio final cotizado")).toHaveTextContent(/32,500\.00/);
    // Emptying one takes the price away again.
    await user.clear(release);
    expect(calculated("Precio final cotizado")).toHaveTextContent("—");
  });

  it("goes back to the saved value when the edit is undone", async () => {
    show(
      1,
      task({
        data: {
          initialToyotaAmount: "30000.00",
          initialCommission: "2500.00",
          accessoryAmount: "0.00",
          releaseProcessingAmount: "0.00",
        },
      }),
    );
    const user = userEvent.setup();
    const field = await amount(/Monto de accesorios/);
    await user.clear(field);
    await user.type(field, "100");
    expect(calculated("Precio final cotizado")).toHaveTextContent(/32,600\.00/);
    await user.clear(field);
    await user.type(field, "0");
    await user.tab();
    expect(calculated("Precio final cotizado")).toHaveTextContent(/32,500\.00/);
  });
});

describe("the final commission", () => {
  const quote = task({
    data: {
      initialToyotaAmount: "30000.00",
      initialCommission: "2500.00",
      accessoryAmount: "1500.00",
      releaseProcessingAmount: "1000.00",
    },
    calculated: { quotedFinalPrice: "35000.00" },
  });
  const final = task({
    number: 3,
    name: "Liquidación de Unidad",
    milestoneNumber: 2,
    data: { vehicleSeries: null, vin: null, finalToyotaAmount: null },
    calculated: { quotedFinalPrice: "35000.00", finalCommission: null },
    documents: [],
  });

  it("follows the final Toyota amount, from task 1's amounts", async () => {
    show(3, final, { [`GET ${path(1)}`]: () => json(quote) });
    const user = userEvent.setup();
    const field = await amount(/Monto final a pagar a Toyota/);
    expect(calculated("Comisión final")).toHaveTextContent("—");
    await user.type(field, "28000");
    await waitFor(() =>
      expect(calculated("Comisión final")).toHaveTextContent(/4,500\.00/),
    );
    await user.clear(field);
    await user.type(field, "27500.5");
    expect(calculated("Comisión final")).toHaveTextContent(/4,999\.50/);
  });

  it("says when the amount would leave no commission", async () => {
    show(3, final, { [`GET ${path(1)}`]: () => json(quote) });
    const user = userEvent.setup();
    await user.type(await amount(/Monto final a pagar a Toyota/), "33000");
    expect(
      await screen.findByText(/La comisión final debe ser mayor que cero/),
    ).toBeVisible();
  });

  it("keeps the saved commission when task 1 cannot be read", async () => {
    show(3, task({ ...final, calculated: { finalCommission: "4500.00" } }));
    await amount(/Monto final a pagar a Toyota/);
    expect(calculated("Comisión final")).toHaveTextContent(/4,500\.00/);
  });
});

describe("the reason for a difference", () => {
  const payment = (data: Record<string, unknown> = {}) =>
    task({
      number: 4,
      name: "Pago del Cliente a Pana",
      milestoneNumber: 2,
      data: {
        bank: null,
        paymentDate: null,
        transactionNumber: null,
        depositedAmount: null,
        mismatchReason: null,
        ...data,
      },
      calculated: { expectedAmount: "35000.00" },
      documents: [],
    });
  const reason = () =>
    screen.getByLabelText("Motivo de la diferencia") as HTMLInputElement;

  it("can be written while the amount is not there yet, or differs", async () => {
    show(4, payment());
    const user = userEvent.setup();
    const deposited = await amount(/Monto depositado/);
    expect(reason()).toBeEnabled();
    await user.type(deposited, "34000");
    expect(reason()).toBeEnabled();
    await user.type(reason(), "Faltó la comisión");
    expect(reason()).toHaveValue("Faltó la comisión");
  });

  it("is blocked when the amount deposited is the amount expected", async () => {
    show(4, payment());
    const user = userEvent.setup();
    await user.type(await amount(/Monto depositado/), "35000");
    expect(reason()).toBeDisabled();
    expect(
      screen.getByText("Los montos coinciden: no hace falta un motivo."),
    ).toBeVisible();
  });

  it("is blocked for the same amount written another way, and open again when it differs", async () => {
    show(4, payment());
    const user = userEvent.setup();
    const deposited = await amount(/Monto depositado/);
    await user.type(deposited, "35000.00");
    expect(reason()).toBeDisabled();
    await user.clear(deposited);
    await user.type(deposited, "35000.01");
    expect(reason()).toBeEnabled();
    expect(screen.queryByText(/Los montos coinciden/)).toBeNull();
  });

  it("loses what was written when the amounts come to match, and sends it as cleared", async () => {
    const requests = show(
      4,
      payment({
        depositedAmount: "34000.00",
        mismatchReason: "Faltó la comisión",
      }),
      { [`PATCH ${path(4)}/data`]: () => json(payment()) },
    );
    const user = userEvent.setup();
    const deposited = await amount(/Monto depositado/);
    expect(reason()).toHaveValue("Faltó la comisión");
    await user.clear(deposited);
    await user.type(deposited, "35000");
    expect(reason()).toBeDisabled();
    expect(reason()).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() =>
      expect(requests.some((r) => r.method === "PATCH")).toBe(true),
    );
    expect(requests.find((r) => r.method === "PATCH")!.body).toEqual({
      version: 3,
      data: { depositedAmount: "35000.00", mismatchReason: null },
    });
  });

  it("is blocked, with the counter still telling its limit, when the amounts match from the start", async () => {
    show(4, payment({ depositedAmount: "35000.00" }));
    await amount(/Monto depositado/);
    expect(reason()).toBeDisabled();
    expect(screen.getByText("0 / 500")).toBeVisible();
  });

  it("is blocked per invoice in task 6, only for the one that matches", async () => {
    const invoices = task({
      number: 6,
      name: "Facturación",
      milestoneNumber: 3,
      data: {
        toyota: {
          invoiceNumber: null,
          invoiceDate: null,
          amount: "27000.00",
          mismatchReason: null,
        },
        commission: {
          invoiceNumber: null,
          invoiceDate: null,
          amount: "3000.00",
          mismatchReason: null,
        },
        accessories: {
          invoiceNumber: null,
          invoiceDate: null,
          amount: null,
          mismatchReason: null,
        },
        release: {
          invoiceNumber: null,
          invoiceDate: null,
          amount: null,
          mismatchReason: null,
        },
      } as never,
      calculated: {
        toyota: { expectedAmount: "27000.00" },
        commission: { expectedAmount: "3500.00" },
        accessories: { expectedAmount: "2500.00" },
        release: { expectedAmount: "2000.00" },
      } as never,
      documents: [],
    });
    show(6, invoices);
    await screen.findAllByLabelText("Motivo de la diferencia");
    const reasons = screen.getAllByLabelText(
      "Motivo de la diferencia",
    ) as HTMLInputElement[];
    expect(reasons.map((r) => r.disabled)).toEqual([true, false, false, false]);
  });
});
