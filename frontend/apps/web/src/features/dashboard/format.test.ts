import { describe, expect, it } from "vitest";
import { changePercent, changeText, shareText, spanText } from "./format";
import { bucketLabel, bucketTitle } from "./labels";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("spanText", () => {
  it("keeps the two largest units", () => {
    expect(spanText(4 * DAY + 3 * HOUR + 12 * MIN)).toBe("4 d 3 h");
    expect(spanText(5 * HOUR + 20 * MIN)).toBe("5 h 20 min");
    expect(spanText(35 * MIN)).toBe("35 min");
  });
  it("drops a unit that is zero and never goes below zero", () => {
    expect(spanText(2 * DAY)).toBe("2 d");
    expect(spanText(3 * HOUR)).toBe("3 h");
    expect(spanText(-5 * HOUR)).toBe("menos de 1 min");
    expect(spanText(20_000)).toBe("menos de 1 min");
  });
});

describe("changePercent", () => {
  it("compares with the earlier value", () => {
    expect(changePercent(36, 34)).toBeCloseTo(5.88, 1);
    expect(changePercent(19, 31)).toBeCloseTo(-38.7, 1);
    expect(changePercent(5, 5)).toBe(0);
  });
  it("has nothing to say when the earlier value is zero", () => {
    expect(changePercent(5, 0)).toBeNull();
    expect(changePercent(0, 0)).toBeNull();
  });
});

describe("changeText", () => {
  it("shows the sign and one decimal", () => {
    expect(changeText(5.88)).toBe("+5.9 %");
    expect(changeText(-38.7)).toBe("-38.7 %");
    expect(changeText(0)).toBe("0 %");
  });
});

describe("shareText", () => {
  it("is a percentage of the whole, or a dash for an empty whole", () => {
    expect(shareText(4, 32)).toBe("12.5 %");
    expect(shareText(0, 0)).toBe("—");
  });
});

describe("trend labels", () => {
  it("labels a day or a week by its first day and a month by its name", () => {
    expect(bucketLabel("2026-11-16", "week")).toBe("16 nov");
    expect(bucketLabel("2026-11-16", "day")).toBe("16 nov");
    expect(bucketLabel("2026-11-01", "month")).toBe("nov 26");
  });
  it("gives the full name for the tooltip", () => {
    expect(bucketTitle("2026-11-16", "week")).toMatch(
      /^Semana del 16 nov\.? 2026$/,
    );
    expect(bucketTitle("2026-11-01", "month")).toMatch(/noviembre.*2026/);
  });
});
