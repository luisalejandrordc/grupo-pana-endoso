import { describe, expect, it } from "vitest";
import {
  COUNTRIES,
  countryByDial,
  countryByIso,
  DEFAULT_COUNTRY,
} from "./countries";
import {
  composePhone,
  maxNationalLength,
  parsePhone,
  phoneProblem,
  sanitizeNational,
} from "./phone";

const country = (iso: string) => countryByIso(iso)!;

describe("the countries", () => {
  it("has every country once, with a code of one to three digits", () => {
    const isos = COUNTRIES.map((c) => c.iso);
    expect(new Set(isos).size).toBe(isos.length);
    expect(COUNTRIES.length).toBeGreaterThan(240);
    for (const c of COUNTRIES) expect(c.dial).toMatch(/^[0-9]{1,3}$/);
  });

  it("starts on Peru", () => {
    expect(DEFAULT_COUNTRY).toMatchObject({
      iso: "PE",
      dial: "51",
      name: "Perú",
    });
  });

  it("is in the order people look for a country, by name", () => {
    const names = COUNTRIES.map((c) => c.name);
    expect(names.slice(0, 3)).toEqual(["Afganistán", "Albania", "Alemania"]);
    expect(names.indexOf("Perú")).toBeGreaterThan(names.indexOf("Paraguay"));
  });

  it("has no calling code that starts another, so a number is never read two ways", () => {
    const codes = [...new Set(COUNTRIES.map((c) => c.dial))];
    for (const a of codes)
      for (const b of codes) if (a !== b) expect(b.startsWith(a)).toBe(false);
  });

  it("answers a shared code with its main country", () => {
    expect(countryByDial("1")?.iso).toBe("US");
    expect(countryByDial("44")?.iso).toBe("GB");
    expect(countryByDial("7")?.iso).toBe("RU");
    expect(countryByDial("358")?.iso).toBe("FI");
    expect(countryByDial("999")).toBeUndefined();
  });

  it("has the countries the product's customers come from", () => {
    for (const [iso, dial] of [
      ["PE", "51"],
      ["US", "1"],
      ["CO", "57"],
      ["MX", "52"],
      ["ES", "34"],
      ["JP", "81"],
      ["CN", "86"],
      ["BR", "55"],
      ["AR", "54"],
      ["CL", "56"],
    ])
      expect(country(iso).dial).toBe(dial);
  });
});

describe("parsePhone", () => {
  it("reads an international number by its code", () => {
    expect(parsePhone("+51 987654321")).toEqual({
      country: country("PE"),
      national: "987654321",
    });
    expect(parsePhone("+57 300 123 4567")).toEqual({
      country: country("CO"),
      national: "300 123 4567",
    });
    expect(parsePhone("+1 202 555 0100")).toEqual({
      country: country("US"),
      national: "202 555 0100",
    });
    expect(parsePhone("+593 99 123 4567").country.iso).toBe("EC");
  });

  it("reads a code of three digits before one of two", () => {
    expect(parsePhone("+598 91234567").country.iso).toBe("UY");
    // Peru's landline area code "1" must not turn "511" into anything else.
    expect(parsePhone("+51 1 555 0100")).toEqual({
      country: country("PE"),
      national: "1 555 0100",
    });
  });

  it("keeps the person's choice among countries that share a code", () => {
    expect(parsePhone("+1 242 555 0100").country.iso).toBe("US");
    expect(parsePhone("+1 242 555 0100", country("BS")).country.iso).toBe("BS");
    expect(parsePhone("+44 20 7946 0958", country("JE")).country.iso).toBe(
      "JE",
    );
    // A different code is a different country, whatever was chosen.
    expect(parsePhone("+57 300 123 4567", country("BS")).country.iso).toBe(
      "CO",
    );
  });

  it("reads a number saved before there was a country as Peruvian", () => {
    expect(parsePhone("987654321")).toEqual({
      country: country("PE"),
      national: "987654321",
    });
    expect(parsePhone("(01) 555-0100").national).toBe("(01) 555-0100");
  });

  it("copes with spaces around the plus and the code", () => {
    expect(parsePhone("  +51   987654321 ")).toEqual({
      country: country("PE"),
      national: "987654321",
    });
  });

  it("does not lose a number whose code is nobody's", () => {
    const parsed = parsePhone("+999 1234567");
    expect(parsed.country.iso).toBe("PE");
    expect(parsed.national).toBe("999 1234567");
  });
});

describe("composePhone", () => {
  it("stores the code and the number as typed", () => {
    expect(composePhone(country("PE"), "987 654 321")).toBe("+51 987 654 321");
    expect(composePhone(country("US"), " 202-555-0100 ")).toBe(
      "+1 202-555-0100",
    );
  });

  it("is empty while there are no digits, so a required phone is seen as missing", () => {
    expect(composePhone(country("PE"), "")).toBe("");
    expect(composePhone(country("PE"), " () - ")).toBe("");
  });

  it("round-trips with parsePhone", () => {
    for (const [iso, number] of [
      ["PE", "987654321"],
      ["CO", "300 123 4567"],
      ["JP", "90-1234-5678"],
      ["BS", "242 555 0100"],
    ]) {
      const phone = composePhone(country(iso), number);
      expect(parsePhone(phone, country(iso))).toEqual({
        country: country(iso),
        national: number,
      });
    }
  });
});

describe("sanitizeNational and maxNationalLength", () => {
  it("keeps digits and the separators people write numbers with", () => {
    expect(sanitizeNational("(01) 555-0100")).toBe("(01) 555-0100");
    expect(sanitizeNational("98a7+65x4321")).toBe("987654321");
  });

  it("leaves room for the code inside what the server takes", () => {
    expect(maxNationalLength(country("PE"))).toBe(16);
    expect(maxNationalLength(country("US"))).toBe(17);
    expect(maxNationalLength(country("BO"))).toBe(15);
    for (const c of COUNTRIES)
      expect(
        composePhone(c, "9".repeat(maxNationalLength(c))).length,
      ).toBeLessThanOrEqual(20);
  });
});

describe("phoneProblem", () => {
  it("accepts a good international number and says nothing about an empty one", () => {
    expect(phoneProblem("+51 987654321")).toBeNull();
    expect(phoneProblem("+51 1 555 0100")).toBeNull();
    expect(phoneProblem("+1 (202) 555-0100")).toBeNull();
    expect(phoneProblem("")).toBeNull();
  });

  it("rejects one with too few digits or too many", () => {
    expect(phoneProblem("+51 98765")).toBe("El teléfono no es válido.");
    expect(phoneProblem("+51 98765432101234")).toBe(
      "El teléfono no es válido.",
    );
    expect(phoneProblem("+503 1234567890123")).toBe(
      "El teléfono no es válido.",
    );
  });

  it("rejects what is not made of digits and separators", () => {
    expect(phoneProblem("+51 98765abc")).toBe("El teléfono no es válido.");
  });

  it("still accepts a number saved before there was a country, by the old rule", () => {
    expect(phoneProblem("999111222")).toBeNull();
    expect(phoneProblem("(01) 555-0100")).toBeNull();
    expect(phoneProblem("12345")).toBe("El teléfono no es válido.");
  });
});

describe("countryByName", () => {
  it("finds a country by its name, whatever the accents and capitals", async () => {
    const { countryByName } = await import("./countries");
    expect(countryByName("Perú")?.iso).toBe("PE");
    expect(countryByName("peru")?.iso).toBe("PE");
    expect(countryByName("  PERÚ ")?.iso).toBe("PE");
    expect(countryByName("islas aland")?.iso).toBe("AX");
  });

  it("finds nothing for what is not a country's name, as a nationality is", async () => {
    const { countryByName } = await import("./countries");
    expect(countryByName("Peruana")).toBeUndefined();
    expect(countryByName("")).toBeUndefined();
  });

  it("gives every country a name of its own", async () => {
    const { COUNTRIES, countryByName } = await import("./countries");
    for (const c of COUNTRIES) expect(countryByName(c.name)?.iso).toBe(c.iso);
  });
});
