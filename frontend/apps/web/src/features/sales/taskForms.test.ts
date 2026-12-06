import { describe, expect, it } from "vitest";
import {
  allFields,
  amountsCoincide,
  amountsDiffer,
  applyChange,
  applyLookup,
  centsOf,
  centsToText,
  isDirty,
  liveAmounts,
  lockedKeys,
  mismatchKeys,
  taskForms,
  toDraft,
  toPayload,
} from "./taskForms";

describe("task form definitions", () => {
  it("define fields for every task and no key twice", () => {
    for (let number = 1; number <= 13; number++) {
      expect(taskForms[number]).toBeDefined();
      const keys = allFields(number).map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
    expect(taskForms[7]).toEqual([]);
  });

  it("use the keys the API uses", () => {
    expect(allFields(1).map((f) => f.key)).toContain("quotedFinalPrice");
    expect(allFields(6).map((f) => f.key)).toContain(
      "releaseProcessing.mismatchReason",
    );
    expect(allFields(10).map((f) => f.key)).toContain("licensePlate");
    expect(allFields(13).map((f) => f.key)).toEqual([
      "surquilloTransferDate",
      "deliveryDate",
    ]);
  });
});

describe("toDraft", () => {
  it("turns the task data into text, with empty for no value", () => {
    const draft = toDraft(1, {
      initialToyotaAmount: "30000.00",
      initialCommission: null,
      quotedFinalPrice: "35000.00",
    });
    expect(draft.initialToyotaAmount).toBe("30000.00");
    expect(draft.initialCommission).toBe("");
    expect(draft.accessoryAmount).toBe("");
    expect(draft.quotedFinalPrice).toBe("35000.00");
  });

  it("reads the nested invoices of task 6", () => {
    const draft = toDraft(6, {
      toyota: {
        number: "F001-000123",
        amount: "30000.00",
        expectedAmount: "30000.00",
      },
      commission: { number: null },
    });
    expect(draft["toyota.number"]).toBe("F001-000123");
    expect(draft["toyota.expectedAmount"]).toBe("30000.00");
    expect(draft["commission.number"]).toBe("");
    expect(draft["accessories.amount"]).toBe("");
  });

  it("copes with no data at all", () => {
    expect(toDraft(9, undefined).personInCharge).toBe("");
  });
});

describe("toPayload", () => {
  const saved = toDraft(1, {
    initialToyotaAmount: "30000.00",
    initialCommission: "3000.00",
    accessoryAmount: "1000.00",
    releaseProcessingAmount: "1000.00",
    quotedFinalPrice: "35000.00",
  });

  it("sends nothing when nothing changed", () => {
    expect(toPayload(1, saved, { ...saved })).toEqual({});
    expect(isDirty(1, saved, { ...saved })).toBe(false);
  });

  it("sends only what changed, trimmed", () => {
    const payload = toPayload(1, saved, {
      ...saved,
      accessoryAmount: " 1200 ",
    });
    expect(payload).toEqual({ accessoryAmount: "1200" });
    expect(isDirty(1, saved, { ...saved, accessoryAmount: "1200" })).toBe(true);
  });

  it("sends null to clear a value that existed", () => {
    expect(toPayload(1, saved, { ...saved, initialCommission: "  " })).toEqual({
      initialCommission: null,
    });
  });

  it("does not send an empty field that was already empty", () => {
    const empty = toDraft(9, {});
    expect(toPayload(9, empty, { ...empty, personInCharge: "   " })).toEqual(
      {},
    );
  });

  it("never sends the calculated fields", () => {
    expect(toPayload(1, saved, { ...saved, quotedFinalPrice: "1" })).toEqual(
      {},
    );
    const payment = toDraft(4, { expectedAmount: "35000.00" });
    expect(toPayload(4, payment, { ...payment, expectedAmount: "9" })).toEqual(
      {},
    );
  });

  it("nests the fields of an invoice", () => {
    const base = toDraft(6, {});
    const payload = toPayload(6, base, {
      ...base,
      "toyota.number": "F001-000123",
      "toyota.amount": "29999",
      "toyota.mismatchReason": "Descuento del banco",
      "commission.date": "2026-03-05",
    });
    expect(payload).toEqual({
      toyota: {
        number: "F001-000123",
        amount: "29999",
        mismatchReason: "Descuento del banco",
      },
      commission: { date: "2026-03-05" },
    });
  });
});

describe("lockedKeys", () => {
  it("follows the financial lock table", () => {
    expect(lockedKeys(1, 1)).toEqual([]);
    expect(lockedKeys(1, 2)).toContain("accessoryAmount");
    expect(lockedKeys(3, 3)).toEqual([]);
    expect(lockedKeys(3, 4)).toEqual(["finalToyotaAmount"]);
    expect(lockedKeys(4, 5)).toEqual([]);
    expect(lockedKeys(4, 6)).toEqual(["depositedAmount"]);
    expect(lockedKeys(5, 13)).toEqual(["depositedAmount"]);
    expect(lockedKeys(2, 13)).toEqual([]);
    expect(lockedKeys(6, 13)).toEqual([]);
  });
});

describe("amountsDiffer", () => {
  it("compares amounts as cents", () => {
    expect(amountsDiffer("35000", "35000.00")).toBe(false);
    expect(amountsDiffer("34999.99", "35000.00")).toBe(true);
  });

  it("is false while either side is empty or not a number", () => {
    expect(amountsDiffer("", "35000.00")).toBe(false);
    expect(amountsDiffer("35000", undefined)).toBe(false);
    expect(amountsDiffer("abc", "35000.00")).toBe(false);
  });
});

describe("task 2: the signer's name source", () => {
  const empty = toDraft(2, {});
  const looked = toDraft(2, {
    signerDocumentType: "DNI",
    signerDocumentNumber: "45871236",
    signerFirstName: "LUIS ALBERTO",
    signerLastName: "QUISPE HUAMÁN",
    signerNameSource: "looked_up",
  });

  it("carries the source in the data without drawing it", () => {
    const field = allFields(2).find((f) => f.key === "signerNameSource")!;
    expect(field.def.kind).toBe("hidden");
    expect(empty.signerNameSource).toBe("");
  });

  it("makes a typed name manual", () => {
    const next = applyChange(2, empty, empty, "signerFirstName", "Luis");
    expect(next.signerNameSource).toBe("manual");
    expect(toPayload(2, empty, next)).toEqual({
      signerFirstName: "Luis",
      signerNameSource: "manual",
    });
  });

  it("puts the source back when the names are back to what the server holds", () => {
    const edited = applyChange(
      2,
      looked,
      { ...looked, signerNameSource: "manual" },
      "signerFirstName",
      "LUIS ALBERTO X",
    );
    expect(edited.signerNameSource).toBe("manual");
    const back = applyChange(
      2,
      looked,
      edited,
      "signerFirstName",
      "LUIS ALBERTO",
    );
    expect(back.signerNameSource).toBe("looked_up");
    expect(isDirty(2, looked, back)).toBe(false);
  });

  it("clears a looked-up name when its document changes", () => {
    const type = applyChange(2, looked, looked, "signerDocumentType", "CE");
    expect(type).toMatchObject({
      signerFirstName: "",
      signerLastName: "",
      signerNameSource: "manual",
    });
    const number = applyChange(
      2,
      looked,
      looked,
      "signerDocumentNumber",
      "45871237",
    );
    expect(number.signerFirstName).toBe("");
    expect(number.signerNameSource).toBe("manual");
  });

  it("leaves typed names alone when the document changes", () => {
    const typed = applyChange(2, empty, empty, "signerFirstName", "Luis");
    const next = applyChange(
      2,
      empty,
      typed,
      "signerDocumentNumber",
      "45871236",
    );
    expect(next.signerFirstName).toBe("Luis");
    expect(next.signerNameSource).toBe("manual");
  });

  it("marks what a lookup filled as looked up", () => {
    const next = applyLookup(empty, { firstName: "LUIS", lastName: "QUISPE" });
    expect(next).toMatchObject({
      signerFirstName: "LUIS",
      signerLastName: "QUISPE",
      signerNameSource: "looked_up",
    });
    // A lookup with no names (a RUC answer) leaves what was there.
    expect(applyLookup(next, {}).signerFirstName).toBe("LUIS");
  });

  it("changes nothing special in other tasks", () => {
    const draft = toDraft(10, {});
    expect(applyChange(10, draft, draft, "licensePlate", "ABC123")).toEqual({
      ...draft,
      licensePlate: "ABC123",
    });
  });
});

describe("limits of the free-text fields", () => {
  it("count the reason for a difference, as the server does", () => {
    for (const number of [4, 5]) {
      const def = allFields(number).find(
        (f) => f.def.key === "mismatchReason",
      )!;
      expect(def.def.limit).toBe(500);
    }
    const invoices = allFields(6).filter((f) => f.def.key === "mismatchReason");
    expect(invoices).toHaveLength(4);
    for (const f of invoices) expect(f.def.limit).toBe(500);
  });
});

describe("amounts", () => {
  it("reads an amount in cents, however it is written", () => {
    expect(centsOf("35000")).toBe(3500000);
    expect(centsOf("35000.5")).toBe(3500050);
    expect(centsOf("35000.50")).toBe(3500050);
    expect(centsOf("35000.")).toBe(3500000);
    expect(centsOf("0.05")).toBe(5);
  });

  it("does not take what is not an amount for one", () => {
    expect(centsOf("")).toBeNull();
    expect(centsOf(undefined)).toBeNull();
    expect(centsOf(".")).toBeNull();
    expect(centsOf("abc")).toBeNull();
    expect(centsOf("1.234")).toBeNull();
    expect(centsOf("-5")).toBeNull();
  });

  it("writes cents back as the amount the API speaks", () => {
    expect(centsToText(3500050)).toBe("35000.50");
    expect(centsToText(5)).toBe("0.05");
    expect(centsToText(0)).toBe("0.00");
    expect(centsToText(-150000)).toBe("-1500.00");
  });

  it("knows two amounts are the same however they are written", () => {
    expect(amountsCoincide("35000", "35000.00")).toBe(true);
    expect(amountsCoincide("35000.5", "35000.50")).toBe(true);
    expect(amountsCoincide("35000", "35000.01")).toBe(false);
    expect(amountsCoincide("", "35000.00")).toBe(false);
    expect(amountsCoincide("35000", undefined)).toBe(false);
  });
});

describe("the amounts that follow what is typed", () => {
  const quote = {
    initialToyotaAmount: "27500.00",
    initialCommission: "3000.00",
    accessoryAmount: "2500.00",
    releaseProcessingAmount: "2000.00",
  };
  const saved1 = toDraft(1, quote, { quotedFinalPrice: "35000.00" });

  it("leaves the server's value alone while nothing it depends on has changed", () => {
    expect(liveAmounts(1, saved1, saved1)).toEqual({});
    // The same amount written another way is not a change.
    expect(
      liveAmounts(1, saved1, { ...saved1, accessoryAmount: "2500" }),
    ).toEqual({});
  });

  it("adds the four amounts of task 1 as one of them changes", () => {
    const draft = { ...saved1, accessoryAmount: "3500.50" };
    expect(liveAmounts(1, saved1, draft)).toEqual({
      quotedFinalPrice: "36000.50",
    });
  });

  it("gives no price for task 1 while an amount is missing, as the server does", () => {
    const draft = { ...saved1, releaseProcessingAmount: "" };
    expect(liveAmounts(1, saved1, draft)).toEqual({ quotedFinalPrice: null });
    expect(
      liveAmounts(1, toDraft(1, {}), {
        ...toDraft(1, {}),
        initialCommission: "5",
      }),
    ).toEqual({
      quotedFinalPrice: null,
    });
  });

  it("works out a first quote as the last amount is typed", () => {
    const empty = toDraft(1, {});
    const typed = {
      ...empty,
      initialToyotaAmount: "27500",
      initialCommission: "3000",
      accessoryAmount: "2500",
      releaseProcessingAmount: "2000.5",
    };
    expect(liveAmounts(1, empty, typed)).toEqual({
      quotedFinalPrice: "35000.50",
    });
  });

  it("works out task 3's final commission from task 1's amounts and the final Toyota amount", () => {
    const saved3 = toDraft(
      3,
      { finalToyotaAmount: "27000.00" },
      { finalCommission: "3500.00" },
    );
    expect(liveAmounts(3, saved3, saved3, quote)).toEqual({});
    const typed = { ...saved3, finalToyotaAmount: "26500.00" };
    expect(liveAmounts(3, saved3, typed, quote)).toEqual({
      finalCommission: "4000.00",
    });
  });

  it("gives no commission while the final Toyota amount is missing, and says what a too-high one makes", () => {
    const saved3 = toDraft(3, { finalToyotaAmount: "27000.00" });
    expect(
      liveAmounts(3, saved3, { ...saved3, finalToyotaAmount: "" }, quote),
    ).toEqual({
      finalCommission: null,
    });
    // More than Toyota was told it would receive plus the commission: the commission would be negative.
    expect(
      liveAmounts(3, saved3, { ...saved3, finalToyotaAmount: "31000" }, quote),
    ).toEqual({
      finalCommission: "-500.00",
    });
  });

  it("waits for task 1's amounts when they have not arrived, instead of guessing", () => {
    const saved3 = toDraft(3, {});
    expect(
      liveAmounts(
        3,
        saved3,
        { ...saved3, finalToyotaAmount: "1000" },
        undefined,
      ),
    ).toEqual({});
    expect(
      liveAmounts(3, saved3, { ...saved3, finalToyotaAmount: "1000" }, null),
    ).toEqual({});
  });

  it("has nothing to work out for the other tasks", () => {
    const draft = toDraft(4, {});
    expect(liveAmounts(4, draft, { ...draft, depositedAmount: "5" })).toEqual(
      {},
    );
  });
});

describe("the reason for a difference", () => {
  it("is found for the amount of a deposit, of Toyota's payment and of each invoice", () => {
    expect(mismatchKeys(4, "depositedAmount")).toEqual({
      reason: "mismatchReason",
      expected: "expectedAmount",
    });
    expect(mismatchKeys(5, "depositedAmount")?.reason).toBe("mismatchReason");
    expect(mismatchKeys(6, "toyota.amount")).toEqual({
      reason: "toyota.mismatchReason",
      expected: "toyota.expectedAmount",
    });
    expect(mismatchKeys(6, "commission.amount")?.expected).toBe(
      "commission.expectedAmount",
    );
  });

  it("is not found for any other field", () => {
    expect(mismatchKeys(4, "bank")).toBeNull();
    expect(mismatchKeys(1, "accessoryAmount")).toBeNull();
    expect(mismatchKeys(6, "toyota.invoiceNumber")).toBeNull();
  });

  it("goes when the amount typed matches the expected one, and a typed reason with it", () => {
    const saved = toDraft(
      4,
      { mismatchReason: "Diferencia por comisión" },
      { expectedAmount: "35000.00" },
    );
    const off = applyChange(4, saved, saved, "depositedAmount", "34000");
    expect(off.mismatchReason).toBe("Diferencia por comisión");
    const matching = applyChange(4, saved, off, "depositedAmount", "35000");
    expect(matching.mismatchReason).toBe("");
  });

  it("is kept while the amounts differ", () => {
    const saved = toDraft(4, {}, { expectedAmount: "35000.00" });
    const typed = applyChange(
      4,
      saved,
      saved,
      "mismatchReason",
      "Faltó un pago",
    );
    const next = applyChange(4, saved, typed, "depositedAmount", "34000");
    expect(next.mismatchReason).toBe("Faltó un pago");
  });

  it("goes for the invoice whose amount matches, and only that one", () => {
    const saved = toDraft(
      6,
      {
        toyota: { mismatchReason: "a" },
        commission: { mismatchReason: "b" },
      },
      {
        toyota: { expectedAmount: "27000.00" },
        commission: { expectedAmount: "3500.00" },
      },
    );
    const next = applyChange(6, saved, saved, "toyota.amount", "27000");
    expect(next["toyota.mismatchReason"]).toBe("");
    expect(next["commission.mismatchReason"]).toBe("b");
  });
});

describe("what is sent for an amount", () => {
  const saved = toDraft(1, {
    initialToyotaAmount: "27500.00",
    initialCommission: "3000.00",
    accessoryAmount: "2500.00",
    releaseProcessingAmount: "2000.00",
  });

  it("is nothing when it is the same amount written another way", () => {
    expect(toPayload(1, saved, { ...saved, accessoryAmount: "2500" })).toEqual(
      {},
    );
    expect(
      toPayload(1, saved, { ...saved, accessoryAmount: "2500.0" }),
    ).toEqual({});
    expect(isDirty(1, saved, { ...saved, accessoryAmount: "2500" })).toBe(
      false,
    );
  });

  it("is the amount, without a dot left hanging", () => {
    expect(toPayload(1, saved, { ...saved, accessoryAmount: "2600." })).toEqual(
      {
        accessoryAmount: "2600",
      },
    );
    expect(
      toPayload(1, saved, { ...saved, accessoryAmount: "2600.50" }),
    ).toEqual({
      accessoryAmount: "2600.50",
    });
  });

  it("is null when an amount is cleared", () => {
    expect(toPayload(1, saved, { ...saved, accessoryAmount: "" })).toEqual({
      accessoryAmount: null,
    });
  });
});
