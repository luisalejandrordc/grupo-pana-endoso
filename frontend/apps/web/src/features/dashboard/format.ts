/** A length of time as its two largest units: "4 d 3 h", "5 h 20 min", "35 min". */
export function spanText(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return "menos de 1 min";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
  return `${rest} min`;
}

/**
 * How much a number changed against the one before it, as a percentage. It is null when there is nothing to
 * compare with (the earlier value is zero), because "a change of infinity" says nothing.
 */
export function changePercent(
  current: number,
  previous: number,
): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

/** "+5,9 %", "-38,7 %" or "0 %". */
export function changeText(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  const text = new Intl.NumberFormat("es-PE", {
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(rounded);
  return `${text} %`;
}

/** Part of a whole as a percentage with one decimal, or a dash when the whole is nothing. */
export function shareText(part: number, whole: number): string {
  if (whole === 0) return "—";
  const value = (part / whole) * 100;
  return `${value.toLocaleString("es-PE", { maximumFractionDigits: 1 })} %`;
}

/** A difference between two percentages, in percentage points: "+2,9 pp". */
export function pointsText(diff: number): string {
  const rounded = Math.round(diff * 10) / 10;
  const text = new Intl.NumberFormat("es-PE", {
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(rounded);
  return `${text} pp`;
}
