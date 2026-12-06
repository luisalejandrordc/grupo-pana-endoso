/**
 * An amount being typed, in dollars. Two texts are kept apart: the one that is stored and sent (`35000.5`, plain
 * digits and a dot, the only form the server reads) and the one that is shown (`USD 35,000.5`, with the currency
 * and the thousands marked). The first is what `parseMoneyText` makes of whatever is in the box.
 */

const PREFIX = "USD ";
/** Digits before the dot: numeric(12,2) holds ten. */
const MAX_INTEGER_DIGITS = 10;

/**
 * What a box holds, reduced to the amount typed: digits and at most one dot, two decimals at most. The currency,
 * the commas, spaces and letters are dropped, so a pasted `USD 35,000.50` and a typed `35000.5` are the same.
 * A trailing dot is kept (`35000.` is a step on the way to `35000.5`); the payload drops it.
 */
export function parseMoneyText(text: string): string {
  const cleaned = text.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  let whole = dot === -1 ? cleaned : cleaned.slice(0, dot);
  const decimals =
    dot === -1
      ? ""
      : cleaned
          .slice(dot + 1)
          .replace(/\./g, "")
          .slice(0, 2);
  whole = whole.replace(/^0+(?=\d)/, "").slice(0, MAX_INTEGER_DIGITS);
  if (whole === "" && dot === -1) return "";
  if (whole === "") whole = "0";
  return dot === -1 ? whole : `${whole}.${decimals}`;
}

/** The amount as it is shown in the box: `USD 35,000.50`. Empty stays empty, so the placeholder shows. */
export function formatMoneyInput(raw: string): string {
  const amount = parseMoneyText(raw);
  if (amount === "") return "";
  const [whole, decimals] = amount.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${PREFIX}${grouped}${amount.includes(".") ? `.${decimals}` : ""}`;
}

/** The amount with its two decimals, once the person is done typing: `35000.5` → `35000.50`. */
export function completeMoneyText(raw: string): string {
  const amount = parseMoneyText(raw);
  if (amount === "") return "";
  const [whole, decimals = ""] = amount.split(".");
  return `${whole}.${(decimals + "00").slice(0, 2)}`;
}

const counts = (char: string) => /[\d.]/.test(char);

/**
 * How many characters of the amount come before a position in the shown text: the length of what the text up to
 * there reads as, so a zero that is added in front of a lone dot (`.` → `0.`) is counted and the caret ends up after
 * the dot, not before it.
 */
export function significantBefore(text: string, position: number): number {
  return parseMoneyText(text.slice(0, position)).length;
}

/** The position in the shown text that has `count` characters that count before it. */
export function positionAfter(shown: string, count: number): number {
  if (count <= 0) return shown.startsWith(PREFIX) ? PREFIX.length : 0;
  let seen = 0;
  for (let index = 0; index < shown.length; index++) {
    if (counts(shown[index]) && ++seen === count) return index + 1;
  }
  return shown.length;
}
