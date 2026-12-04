import { describe, expect, it } from "vitest";
import { COUNTRIES } from "./countries";
import { flagUrl } from "./flags";

describe("flags", () => {
  it("has the flag of every country in the selector", () => {
    const without = COUNTRIES.filter((c) => !flagUrl(c.iso)).map((c) => c.iso);
    expect(without).toEqual([]);
  });

  it("gives an image file for a country, and nothing for what is not one", () => {
    expect(flagUrl("PE")).toMatch(/PE.*\.svg/);
    expect(flagUrl("ZZ")).toBeUndefined();
  });
});
