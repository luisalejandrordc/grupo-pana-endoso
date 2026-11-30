/**
 * What a valid document number looks like, per type: the same rules the server applies. Customers and employees
 * share them, so both forms agree on what is worth checking and what to say when it is not.
 */
const patterns: Record<string, RegExp> = {
  DNI: /^[0-9]{8}$/,
  RUC: /^[0-9]{11}$/,
  CE: /^[A-Z0-9]{9}$/,
  PAS: /^[A-Z0-9]{6,12}$/,
  CDI: /^[A-Z0-9]{8,12}$/,
};

/** How each document is described when asking for it: "Ingresa un DNI de 8 dígitos…". */
const rules: Record<string, string> = {
  DNI: "un DNI de 8 dígitos",
  RUC: "un RUC de 11 dígitos",
  CE: "un carné de extranjería de 9 caracteres",
  PAS: "un pasaporte de 6 a 12 caracteres",
  CDI: "un carné diplomático de 8 a 12 caracteres",
};

export function normalizeDocumentNumber(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidDocumentNumber(docType: string, value: string) {
  return patterns[docType]?.test(normalizeDocumentNumber(value)) ?? false;
}

/** "Ingresa un DNI de 8 dígitos para consultarlo." */
export function invalidDocumentMessage(docType: string) {
  return `Ingresa ${rules[docType] ?? "un número de documento válido"} para consultarlo.`;
}
