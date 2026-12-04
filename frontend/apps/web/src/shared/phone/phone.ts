import {
  countryByDial,
  DEFAULT_COUNTRY,
  MAX_DIAL_LENGTH,
  type Country,
} from "./countries";

/**
 * How a phone is stored: in international form, `+51 987654321` (a plus, the country's code, a space, the number
 * as typed). The server keeps it as text, and the emails and the portal read a leading "+" as "this number already
 * has its country", so a chat link works for any country. Numbers saved before there was a country selector
 * (`987654321`, `(01) 555-0100`) have no "+" and are still read, as Peruvian ones.
 */

/** The server accepts 6 to 20 characters of digits, +, spaces, brackets and hyphens. */
const SERVER_LIMIT = 20;
/** E.164: a number has at most 15 digits, country code included. */
const MAX_DIGITS = 15;
/** Fewer digits than this is not a phone number anywhere the product sells. */
const MIN_NATIONAL_DIGITS = 6;

const legacyPattern = /^[0-9+()\-\s]{6,20}$/;

const digitsOf = (text: string) => text.replace(/\D/g, "");

/** What a person may type in the number: digits and the separators people write them with. */
export const sanitizeNational = (text: string) =>
  text.replace(/[^0-9()\-\s]/g, "");

/** The most characters the number can take for a country, so the whole phone stays within what the server takes. */
export const maxNationalLength = (country: Country) =>
  SERVER_LIMIT - (country.dial.length + 2);

export interface ParsedPhone {
  country: Country;
  national: string;
}

/**
 * Splits a stored phone into its country and its number. A number that starts with "+" is read by its calling code
 * (several countries share one: `preferred` keeps the person's choice among them); one that does not is Peruvian,
 * or the `preferred` country when there is one.
 */
export function parsePhone(
  value: string,
  preferred: Country = DEFAULT_COUNTRY,
): ParsedPhone {
  const text = value.trim();
  if (!text.startsWith("+")) return { country: preferred, national: text };
  const digits = digitsOf(text);
  for (
    let length = Math.min(MAX_DIAL_LENGTH, digits.length);
    length >= 1;
    length--
  ) {
    const found = countryByDial(digits.slice(0, length));
    if (!found) continue;
    // The number is what follows the code in the text, keeping the way it was written.
    const national = text
      .slice(1)
      .replace(/^\s*/, "")
      .slice(found.dial.length)
      .trim();
    return {
      country: found.dial === preferred.dial ? preferred : found,
      national,
    };
  }
  // A "+" with a code that is not any country's: kept as it is, for the person to correct.
  return { country: preferred, national: text.replace(/^\+/, "") };
}

/** The phone to store: empty while there are no digits, so a required phone is still seen as missing. */
export function composePhone(country: Country, national: string): string {
  const number = national.trim();
  if (digitsOf(number) === "") return "";
  return `+${country.dial} ${number}`;
}

/** What is wrong with a phone, or null. An empty one is not judged here: whether it is required is the form's. */
export function phoneProblem(value: string): string | null {
  const text = value.trim();
  if (text === "") return null;
  if (!text.startsWith("+"))
    return legacyPattern.test(text) ? null : "El teléfono no es válido.";
  const { country, national } = parsePhone(text);
  const digits = digitsOf(national).length;
  if (
    text.length > SERVER_LIMIT ||
    !/^\+[0-9\s()-]+$/.test(text) ||
    digits < MIN_NATIONAL_DIGITS ||
    country.dial.length + digits > MAX_DIGITS
  )
    return "El teléfono no es válido.";
  return null;
}
