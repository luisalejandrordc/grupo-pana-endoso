import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { CountryField } from "./CountryField";

function Harness({
  initial = "",
  seen = vi.fn(),
  error,
  disabled,
  required,
}: {
  initial?: string;
  seen?: (value: string) => void;
  error?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <CountryField
      label="País de nacionalidad"
      value={value}
      error={error}
      disabled={disabled}
      required={required}
      onChange={(next) => {
        setValue(next);
        seen(next);
      }}
    />
  );
}

const select = () =>
  screen.getByLabelText("País de nacionalidad") as HTMLSelectElement;
const face = () =>
  select()
    .closest(".country-box")!
    .querySelector(".country-face") as HTMLElement;
const flagSrc = () =>
  (face().querySelector("img.flag") as HTMLImageElement | null)?.getAttribute(
    "src",
  ) ?? "";
const options = () =>
  within(select())
    .getAllByRole("option")
    .map((o) => o.textContent);

describe("CountryField", () => {
  it("asks for a country when there is none, instead of showing an empty box", () => {
    render(<Harness />);
    expect(face()).toHaveTextContent("Selecciona un país");
    expect(face().querySelector("img")).toBeNull();
    expect(select()).toHaveValue("");
  });

  it("lists every country by its name, without codes, with the invitation first", () => {
    render(<Harness />);
    const labels = options();
    expect(labels[0]).toBe("Selecciona un país");
    expect(labels.length).toBeGreaterThan(240);
    for (const name of [
      "Perú",
      "Estados Unidos",
      "Japón",
      "Chile",
      "España",
      "Colombia",
    ])
      expect(labels).toContain(name);
    expect(labels.some((label) => /\(\+\d+\)/.test(label ?? ""))).toBe(false);
  });

  it("shows the flag and the name of the country chosen, and keeps its name", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    await userEvent.setup().selectOptions(select(), "Japón");
    expect(face()).toHaveTextContent("Japón");
    expect(flagSrc()).toContain("JP");
    expect(seen).toHaveBeenLastCalledWith("Japón");
  });

  it("shows a stored country, whatever the accents and capitals it was saved with", () => {
    render(<Harness initial="peru" />);
    expect(face()).toHaveTextContent("Perú");
    expect(flagSrc()).toContain("PE");
    expect(select()).toHaveValue("Perú");
  });

  it("shows a value saved before the selector as it is, marked, until a country is chosen", async () => {
    const seen = vi.fn();
    render(<Harness initial="Peruana" seen={seen} />);
    expect(face()).toHaveTextContent("Peruana");
    expect(face().querySelector("img")).toBeNull();
    expect(options()).toContain("Peruana (valor anterior)");
    expect(select()).toHaveValue("Peruana");
    // Looking at it changes nothing.
    expect(seen).not.toHaveBeenCalled();

    await userEvent.setup().selectOptions(select(), "Perú");
    expect(face()).toHaveTextContent("Perú");
    expect(seen).toHaveBeenLastCalledWith("Perú");
  });

  it("can be emptied again", async () => {
    const seen = vi.fn();
    render(<Harness initial="Chile" seen={seen} />);
    await userEvent.setup().selectOptions(select(), "");
    expect(seen).toHaveBeenLastCalledWith("");
    expect(face()).toHaveTextContent("Selecciona un país");
  });

  it("is a real select under the drawn face, which a screen reader does not read twice", () => {
    render(<Harness initial="Perú" required />);
    expect(face()).toHaveAttribute("aria-hidden", "true");
    expect(select()).toHaveAccessibleName("País de nacionalidad");
    expect(select()).toBeRequired();
    expect(select().selectedOptions[0]).toHaveTextContent("Perú");
  });

  it("says what is wrong next to it", () => {
    render(<Harness error="Selecciona el país de nacionalidad." />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Selecciona el país de nacionalidad.",
    );
    expect(select()).toHaveAttribute("aria-invalid", "true");
  });

  it("can be disabled", () => {
    render(<Harness disabled initial="Perú" />);
    expect(select()).toBeDisabled();
  });
});
