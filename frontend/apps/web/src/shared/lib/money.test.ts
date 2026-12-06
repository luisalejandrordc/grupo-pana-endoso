import { describe, expect, it } from "vitest";
import {
  completeMoneyText,
  formatMoneyInput,
  parseMoneyText,
  positionAfter,
  significantBefore,
} from "./money";

describe("parseMoneyText", () => {
  it("reads what is typed as digits and one dot", () => {
    expect(parseMoneyText("35000")).toBe("35000");
    expect(parseMoneyText("35000.5")).toBe("35000.5");
    expect(parseMoneyText("35000.50")).toBe("35000.50");
    expect(parseMoneyText("")).toBe("");
  });

  it("drops the currency, the commas and the spaces, so a pasted amount is the same as a typed one", () => {
    expect(parseMoneyText("USD 35,000.50")).toBe("35000.50");
    expect(parseMoneyText(" 1,234,567.8 ")).toBe("1234567.8");
    expect(parseMoneyText("US$ 12")).toBe("12");
  });

  it("keeps a trailing dot, since it is a step on the way to the decimals", () => {
    expect(parseMoneyText("35000.")).toBe("35000.");
  });

  it("allows two decimals at most, and only one dot", () => {
    expect(parseMoneyText("1.234")).toBe("1.23");
    expect(parseMoneyText("1.2.3")).toBe("1.23");
  });

  it("starts a bare dot with a zero, and drops the zeros that lead", () => {
    expect(parseMoneyText(".5")).toBe("0.5");
    expect(parseMoneyText("007")).toBe("7");
    expect(parseMoneyText("00.5")).toBe("0.5");
    expect(parseMoneyText("0")).toBe("0");
  });

  it("holds ten digits before the dot, what the server's numeric(12,2) holds", () => {
    expect(parseMoneyText("123456789012")).toBe("1234567890");
  });

  it("ignores letters and signs", () => {
    expect(parseMoneyText("abc")).toBe("");
    expect(parseMoneyText("-5")).toBe("5");
  });
});

describe("formatMoneyInput", () => {
  it("shows the currency and marks the thousands", () => {
    expect(formatMoneyInput("35000")).toBe("USD 35,000");
    expect(formatMoneyInput("35000.5")).toBe("USD 35,000.5");
    expect(formatMoneyInput("35000.00")).toBe("USD 35,000.00");
    expect(formatMoneyInput("1234567.89")).toBe("USD 1,234,567.89");
    expect(formatMoneyInput("999")).toBe("USD 999");
  });

  it("keeps the dot being typed", () => {
    expect(formatMoneyInput("35000.")).toBe("USD 35,000.");
  });

  it("stays empty when there is nothing, so the placeholder shows", () => {
    expect(formatMoneyInput("")).toBe("");
    expect(formatMoneyInput("abc")).toBe("");
  });

  it("is the same format the calculated fields use, USD XX,XXX.XX", () => {
    expect(formatMoneyInput("32500.00")).toBe("USD 32,500.00");
  });
});

describe("completeMoneyText", () => {
  it("gives the amount its two decimals", () => {
    expect(completeMoneyText("35000")).toBe("35000.00");
    expect(completeMoneyText("35000.5")).toBe("35000.50");
    expect(completeMoneyText("35000.")).toBe("35000.00");
    expect(completeMoneyText("0")).toBe("0.00");
    expect(completeMoneyText("")).toBe("");
  });
});

describe("the caret", () => {
  it("counts only digits and the dot before a position", () => {
    expect(significantBefore("USD 35,000.50", 0)).toBe(0);
    expect(significantBefore("USD 35,000.50", 4)).toBe(0);
    expect(significantBefore("USD 35,000.50", 7)).toBe(2);
    expect(significantBefore("USD 35,000.50", 8)).toBe(3);
    expect(significantBefore("USD 35,000.50", 13)).toBe(8);
  });

  it("counts the zero that is added before a lone dot, so the caret ends after the dot", () => {
    expect(significantBefore(".", 1)).toBe(2);
    expect(significantBefore("USD .", 5)).toBe(2);
    expect(positionAfter("USD 0.", 2)).toBe(6);
  });

  it("finds the position after that many in the new text, past any comma that appeared", () => {
    expect(positionAfter("USD 35,000", 2)).toBe(6);
    expect(positionAfter("USD 35,000", 3)).toBe(8);
    expect(positionAfter("USD 350,000", 3)).toBe(7);
    expect(positionAfter("USD 35,000.5", 7)).toBe(12);
  });

  it("goes after the currency when nothing has been typed, and to the end when everything has", () => {
    expect(positionAfter("USD 5", 0)).toBe(4);
    expect(positionAfter("USD 5", 99)).toBe(5);
    expect(positionAfter("", 0)).toBe(0);
  });
});
