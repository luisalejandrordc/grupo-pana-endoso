import { describe, expect, it } from "vitest";
import {
  invalidDocumentMessage,
  isValidDocumentNumber,
  normalizeDocumentNumber,
} from "./documentFormats";

describe("document formats", () => {
  it("accepts what the server accepts, per type", () => {
    expect(isValidDocumentNumber("DNI", "45871236")).toBe(true);
    expect(isValidDocumentNumber("RUC", "20123456789")).toBe(true);
    expect(isValidDocumentNumber("CE", "001234567")).toBe(true);
    expect(isValidDocumentNumber("PAS", "ab1234")).toBe(true);
    expect(isValidDocumentNumber("CDI", "CD123456")).toBe(true);
  });

  it("rejects what is too short, too long or not the right characters", () => {
    expect(isValidDocumentNumber("DNI", "4587123")).toBe(false);
    expect(isValidDocumentNumber("DNI", "458712360")).toBe(false);
    expect(isValidDocumentNumber("DNI", "4587123A")).toBe(false);
    expect(isValidDocumentNumber("RUC", "2012345678")).toBe(false);
    expect(isValidDocumentNumber("PAS", "AB123")).toBe(false);
    expect(isValidDocumentNumber("XYZ", "123")).toBe(false);
  });

  it("ignores spaces and case, as the server does", () => {
    expect(normalizeDocumentNumber(" ab 12 34 ")).toBe("AB1234");
    expect(isValidDocumentNumber("PAS", "ab 12 34")).toBe(true);
    expect(isValidDocumentNumber("DNI", "4587 1236")).toBe(true);
  });

  it("says what each document looks like when asking for it", () => {
    expect(invalidDocumentMessage("DNI")).toBe(
      "Ingresa un DNI de 8 dígitos para consultarlo.",
    );
    expect(invalidDocumentMessage("RUC")).toBe(
      "Ingresa un RUC de 11 dígitos para consultarlo.",
    );
    expect(invalidDocumentMessage("CE")).toContain("9 caracteres");
    expect(invalidDocumentMessage("???")).toBe(
      "Ingresa un número de documento válido para consultarlo.",
    );
  });
});
