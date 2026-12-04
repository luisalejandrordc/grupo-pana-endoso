import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PhoneField } from "./PhoneField";

/** The field in a form that keeps the text, as the real ones do; `seen` records what the form would hold. */
function Harness({
  initial = "",
  seen = vi.fn(),
  error,
  disabled,
}: {
  initial?: string;
  seen?: (value: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <PhoneField
      label="Teléfono"
      value={value}
      error={error}
      disabled={disabled}
      onChange={(next) => {
        setValue(next);
        seen(next);
      }}
    />
  );
}

const country = () =>
  screen.getByLabelText("País de Teléfono") as HTMLSelectElement;
const number = () => screen.getByLabelText("Teléfono") as HTMLInputElement;
const selectedText = () => country().selectedOptions[0].textContent;
/** What is seen of the country: the flag and the code, drawn over the real select. */
const face = () =>
  country()
    .closest(".phone-code")!
    .querySelector(".phone-code-face") as HTMLElement;
const flagSrc = () =>
  (face().querySelector("img.flag") as HTMLImageElement | null)?.getAttribute(
    "src",
  ) ?? "";
const last = (seen: ReturnType<typeof vi.fn>) =>
  seen.mock.calls[seen.mock.calls.length - 1]?.[0];

describe("PhoneField", () => {
  it("starts on Peru, +51", () => {
    render(<Harness />);
    expect(selectedText()).toBe("Perú (+51)");
    expect(number()).toHaveValue("");
  });

  it("offers every country with its code, Peru among them", () => {
    render(<Harness />);
    const labels = within(country())
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(labels.length).toBeGreaterThan(240);
    for (const expected of [
      "Perú (+51)",
      "Estados Unidos (+1)",
      "Colombia (+57)",
      "España (+34)",
      "Japón (+81)",
      "República Democrática del Congo (+243)",
      "Islas Åland (+358)",
    ])
      expect(labels).toContain(expected);
  });

  it("stores the number with the country's code", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    await userEvent.setup().type(number(), "987654321");
    expect(last(seen)).toBe("+51 987654321");
  });

  it("lets spaces be typed, as people write numbers", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    await userEvent.setup().type(number(), "987 654 321");
    expect(number()).toHaveValue("987 654 321");
    expect(last(seen)).toBe("+51 987 654 321");
  });

  it("changes the code when another country is chosen, keeping the number", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.type(number(), "300 123 4567");
    await user.selectOptions(country(), "CO");
    expect(selectedText()).toBe("Colombia (+57)");
    expect(number()).toHaveValue("300 123 4567");
    expect(last(seen)).toBe("+57 300 123 4567");
  });

  it("remembers the country chosen before any number is typed, and stores nothing yet", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.selectOptions(country(), "MX");
    expect(last(seen)).toBe("");
    expect(selectedText()).toBe("México (+52)");
    await user.type(number(), "5512345678");
    expect(last(seen)).toBe("+52 5512345678");
  });

  it("is empty again when the number is cleared, so a required phone is seen as missing", async () => {
    const seen = vi.fn();
    render(<Harness initial="+51 987654321" seen={seen} />);
    await userEvent.setup().clear(number());
    expect(last(seen)).toBe("");
  });

  it("shows a stored international number as its country and its number", () => {
    render(<Harness initial="+57 300 123 4567" />);
    expect(selectedText()).toBe("Colombia (+57)");
    expect(number()).toHaveValue("300 123 4567");
  });

  it("shows a number saved before there was a country as a Peruvian one, without changing it", () => {
    const seen = vi.fn();
    render(<Harness initial="999111222" seen={seen} />);
    expect(selectedText()).toBe("Perú (+51)");
    expect(number()).toHaveValue("999111222");
    expect(seen).not.toHaveBeenCalled();
  });

  it("shows the main country of a shared code, and keeps the one chosen among them", async () => {
    const seen = vi.fn();
    render(<Harness initial="+1 242 555 0100" seen={seen} />);
    expect(selectedText()).toBe("Estados Unidos (+1)");
    const user = userEvent.setup();
    await user.selectOptions(country(), "BS");
    expect(selectedText()).toBe("Bahamas (+1)");
    await user.type(number(), "9");
    expect(selectedText()).toBe("Bahamas (+1)");
    expect(last(seen)).toBe("+1 242 555 01009");
  });

  it("chooses the country by itself when a number is pasted with its own code", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.click(number());
    await user.paste("+34 612 345 678");
    expect(selectedText()).toBe("España (+34)");
    expect(number()).toHaveValue("612 345 678");
    expect(last(seen)).toBe("+34 612 345 678");
  });

  it("keeps only digits and the separators of a number", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    await userEvent.setup().type(number(), "98a7-65x4(3)21");
    expect(number()).toHaveValue("987-654(3)21");
  });

  it("stops where the whole phone would be longer than the server takes", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    await userEvent.setup().type(number(), "1".repeat(40));
    expect(last(seen).length).toBeLessThanOrEqual(20);
  });

  it("follows the value when the form changes it, as when a record is reloaded", () => {
    const { rerender } = render(
      <PhoneField
        label="Teléfono"
        value="+51 987654321"
        onChange={() => undefined}
      />,
    );
    expect(selectedText()).toBe("Perú (+51)");
    rerender(
      <PhoneField
        label="Teléfono"
        value="+81 90 1234 5678"
        onChange={() => undefined}
      />,
    );
    expect(selectedText()).toBe("Japón (+81)");
    expect(number()).toHaveValue("90 1234 5678");
  });

  it("says what is wrong next to the number, not in the selector", () => {
    render(<Harness error="El teléfono no es válido." />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "El teléfono no es válido.",
    );
    expect(number()).toHaveAttribute("aria-invalid", "true");
    expect(country()).not.toHaveAttribute("aria-invalid");
  });

  it("can be disabled, both parts", () => {
    render(<Harness disabled />);
    expect(country()).toBeDisabled();
    expect(number()).toBeDisabled();
  });

  it("labels the selector with the field it belongs to", () => {
    render(
      <>
        <PhoneField
          label="Teléfono corporativo"
          value=""
          onChange={() => undefined}
        />
        <PhoneField
          label="Teléfono personal"
          value=""
          onChange={() => undefined}
        />
      </>,
    );
    expect(screen.getByLabelText("País de Teléfono corporativo")).toBeVisible();
    expect(screen.getByLabelText("País de Teléfono personal")).toBeVisible();
    expect(screen.getByLabelText("Teléfono corporativo")).toBeVisible();
  });

  describe("what is seen of the country", () => {
    it("is the flag and the code, small, and not the name", () => {
      render(<Harness />);
      expect(face()).toHaveTextContent("+51");
      expect(face()).not.toHaveTextContent("Perú");
      expect(flagSrc()).toContain("PE");
    });

    it("changes with the country chosen", async () => {
      render(<Harness />);
      await userEvent.setup().selectOptions(country(), "CO");
      expect(face()).toHaveTextContent("+57");
      expect(flagSrc()).toContain("CO");
      expect(flagSrc()).not.toContain("PE");
    });

    it("follows a stored number and a pasted one", async () => {
      render(<Harness initial="+81 90 1234 5678" />);
      expect(face()).toHaveTextContent("+81");
      expect(flagSrc()).toContain("JP");
      const user = userEvent.setup();
      await user.clear(number());
      await user.paste("+34 612 345 678");
      expect(face()).toHaveTextContent("+34");
      expect(flagSrc()).toContain("ES");
    });

    it("keeps the flag of the one chosen among countries that share a code", async () => {
      render(<Harness initial="+1 242 555 0100" />);
      expect(flagSrc()).toContain("US");
      await userEvent.setup().selectOptions(country(), "BS");
      expect(face()).toHaveTextContent("+1");
      expect(flagSrc()).toContain("BS");
    });

    it("is hidden from a screen reader, which hears the real select with the name and the code", () => {
      render(<Harness />);
      expect(face()).toHaveAttribute("aria-hidden", "true");
      expect(face().querySelector("img")).toHaveAttribute("alt", "");
      expect(country()).toHaveAccessibleName("País de Teléfono");
      expect(country().selectedOptions[0]).toHaveTextContent("Perú (+51)");
    });

    it("has the real select over all of it, so a click opens the list", () => {
      render(<Harness />);
      const box = country().closest(".phone-code")!;
      expect(box.contains(country())).toBe(true);
      expect(country()).toHaveClass("phone-code-select");
    });
  });
});
