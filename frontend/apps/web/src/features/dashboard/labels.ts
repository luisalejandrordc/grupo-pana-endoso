import type { Role } from "../../shared/types";
import type { TabId } from "./queries";

export const tabLabels: Record<TabId, string> = {
  summary: "Resumen",
  process: "Proceso",
  market: "Mercado",
  finance: "Finanzas",
  advisors: "Asesores",
  system: "Sistema",
};

/** The tabs a role sees, in order. Advisors never see the team or the system. */
export function tabsFor(role: Role): TabId[] {
  const all: TabId[] = ["summary", "process", "market", "finance"];
  if (role !== "sales_advisor") all.push("advisors");
  if (role === "system_admin") all.push("system");
  return all;
}

export const attentionLabels = {
  overdue: "Con retraso",
  approaching: "Por vencer",
  stalled: "Sin iniciar",
} as const;

export const invoiceLabels: Record<string, string> = {
  toyota: "Toyota",
  commission: "Comisión",
  accessories: "Accesorios",
  release_processing: "Trámite de liberación",
};

/** "2026-11" as "nov 26", for chart axes. Lower case and without the period, whatever the ICU data returns. */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-");
  const date = new Date(Date.UTC(Number(year), Number(m) - 1, 1));
  const name = new Intl.DateTimeFormat("es-PE", {
    month: "short",
    timeZone: "UTC",
  }).format(date);
  return `${name.replace(".", "").toLowerCase()} ${year.slice(2)}`;
}

/** A percentage with one decimal, or a dash. */
export function percent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value.toLocaleString("es-PE", { maximumFractionDigits: 1 })} %`;
}

/** A number of hours as a short human text: minutes, hours or days. */
export function durationText(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return "—";
  if (hours < 1) return `${Math.round(hours * 60)} min`;
  if (hours < 48)
    return `${hours.toLocaleString("es-PE", { maximumFractionDigits: 1 })} h`;
  return `${(hours / 24).toLocaleString("es-PE", { maximumFractionDigits: 1 })} d`;
}

export function daysText(days: number | null | undefined): string {
  if (days === null || days === undefined) return "—";
  return `${days.toLocaleString("es-PE", { maximumFractionDigits: 1 })} d`;
}

/** "2026-11-22" as "22 nov 2026". The text is a plain date, so it is formatted in UTC and no zone can shift it. */
export function dayText(date: string): string {
  return new Intl.DateTimeFormat("es-PE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export type TrendUnit = "day" | "week" | "month";

export const trendUnitNames: Record<
  TrendUnit,
  { adjective: string; noun: string }
> = {
  day: { adjective: "diaria", noun: "día" },
  week: { adjective: "semanal", noun: "semana" },
  month: { adjective: "mensual", noun: "mes" },
};

/** The label under a trend bar: "16 nov" for a day or a week (its Monday), "nov 26" for a month. */
export function bucketLabel(start: string, unit: TrendUnit): string {
  if (unit === "month") return monthLabel(start.slice(0, 7));
  return new Intl.DateTimeFormat("es-PE", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
    .format(new Date(`${start}T00:00:00Z`))
    .replace(".", "");
}

/** The full name of a trend bar, shown in its tooltip. */
export function bucketTitle(start: string, unit: TrendUnit): string {
  switch (unit) {
    case "day":
      return dayText(start);
    case "week":
      return `Semana del ${dayText(start)}`;
    case "month":
      return new Intl.DateTimeFormat("es-PE", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${start}T00:00:00Z`));
  }
}

/**
 * The milestone each customer email belongs to, by the task that triggers it (the same seven tasks the backend
 * notifies on). Task 11 and task 13 are both in the last milestone.
 */
const milestoneOfTask: Record<number, number> = {
  1: 1,
  3: 2,
  6: 3,
  7: 4,
  10: 5,
  11: 6,
  13: 6,
};

const emailTypeLabels: Record<string, string> = {
  employee_activation: "Activación de colaborador",
  employee_activated: "Cuenta de colaborador activada",
  employee_password_reset: "Restablecer contraseña (colaborador)",
  customer_activation: "Activación de cliente",
  customer_activated: "Cuenta de cliente activada",
  customer_password_reset: "Restablecer contraseña (cliente)",
  sale_created: "Venta creada (cliente)",
  sale_assigned: "Venta asignada (asesor)",
  sale_unassigned: "Venta reasignada (asesor anterior)",
  advisor_changed: "Cambio de asesor (cliente)",
  sla_warning: "Aviso de plazo por vencer",
  sla_overdue_reminder: "Recordatorio de tarea con retraso",
};

/** A kind of email as people read it: "Hito 1 · Tarea 1", "Venta reasignada (asesor anterior)". An unknown kind shows as it is. */
export function emailTypeLabel(type: string): string {
  const task = /^milestone_task_(\d+)$/.exec(type);
  if (task) {
    const number = Number(task[1]);
    const milestone = milestoneOfTask[number];
    return milestone
      ? `Hito ${milestone} · Tarea ${number}`
      : `Tarea ${number}`;
  }
  return emailTypeLabels[type] ?? type;
}

/** An amount from the API ("35000.00") as "35,000.00", with no currency: the column group says it is USD. */
export function amountText(value: string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (Number.isNaN(number)) return value;
  return number.toLocaleString("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
