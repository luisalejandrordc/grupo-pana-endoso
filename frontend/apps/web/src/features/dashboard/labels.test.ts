import { describe, expect, it } from "vitest";
import { emailTypeLabel } from "./labels";

describe("emailTypeLabel", () => {
  it("names the milestone and the task of a customer milestone email", () => {
    expect(emailTypeLabel("milestone_task_1")).toBe("Hito 1 · Tarea 1");
    expect(emailTypeLabel("milestone_task_3")).toBe("Hito 2 · Tarea 3");
    expect(emailTypeLabel("milestone_task_13")).toBe("Hito 6 · Tarea 13");
  });

  it("reads the other kinds in plain Spanish", () => {
    expect(emailTypeLabel("sale_unassigned")).toBe(
      "Venta reasignada (asesor anterior)",
    );
    expect(emailTypeLabel("employee_password_reset")).toBe(
      "Restablecer contraseña (colaborador)",
    );
  });

  it("shows a kind it does not know as it is, so a new one is never hidden", () => {
    expect(emailTypeLabel("something_new")).toBe("something_new");
  });
});
