import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MoneyField } from "./MoneyField";

/** The field in a form that keeps the plain amount, as the task forms do; `seen` records what the form holds. */
function Harness({
  initial = "",
  seen = vi.fn(),
  disabled,
  error,
}: {
  initial?: string;
  seen?: (value: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <MoneyField
      label="Monto"
      value={value}
      disabled={disabled}
      error={error}
      onChange={(next) => {
        setValue(next);
        seen(next);
      }}
    />
  );
}

const box = () => screen.getByLabelText("Monto") as HTMLInputElement;
const last = (seen: ReturnType<typeof vi.fn>) =>
  seen.mock.calls[seen.mock.calls.length - 1]?.[0];

describe("MoneyField", () => {
  it("is empty with the currency as its placeholder", () => {
    render(<Harness />);
    expect(box()).toHaveValue("");
    expect(box()).toHaveAttribute("placeholder", "USD 0.00");
    expect(box()).toHaveAttribute("inputmode", "decimal");
  });

  it("shows the currency and the thousands as the digits are typed", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.type(box(), "3");
    expect(box()).toHaveValue("USD 3");
    await user.type(box(), "5000");
    expect(box()).toHaveValue("USD 35,000");
    await user.type(box(), "1");
    expect(box()).toHaveValue("USD 350,001");
    // The form holds the plain amount, which is what the server reads.
    expect(last(seen)).toBe("350001");
  });

  it("shows the decimals as they are typed, and the form holds them without the dot until they come", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.type(box(), "35000.");
    expect(box()).toHaveValue("USD 35,000.");
    await user.type(box(), "5");
    expect(box()).toHaveValue("USD 35,000.5");
    expect(last(seen)).toBe("35000.5");
    await user.type(box(), "07");
    expect(box()).toHaveValue("USD 35,000.50");
  });

  it("completes the two decimals when the box is left", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.type(box(), "35000.5");
    await user.tab();
    expect(box()).toHaveValue("USD 35,000.50");
    expect(last(seen)).toBe("35000.50");
  });

  it("completes a whole amount, and leaves an empty box empty", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.type(box(), "1200");
    await user.tab();
    expect(box()).toHaveValue("USD 1,200.00");
    await user.clear(box());
    await user.tab();
    expect(box()).toHaveValue("");
    expect(last(seen)).toBe("");
  });

  it("shows a stored amount in the same format the calculated fields use", () => {
    render(<Harness initial="32500.00" />);
    expect(box()).toHaveValue("USD 32,500.00");
  });

  it("reads a pasted amount, with its currency and commas", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    const user = userEvent.setup();
    await user.click(box());
    await user.paste("USD 1,234,567.8");
    expect(box()).toHaveValue("USD 1,234,567.8");
    expect(last(seen)).toBe("1234567.8");
  });

  it("takes only digits and a dot, and two decimals at most", async () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    await userEvent.setup().type(box(), "a1b2-3.456");
    expect(box()).toHaveValue("USD 123.45");
    expect(last(seen)).toBe("123.45");
  });

  it("begins a bare dot with a zero", async () => {
    render(<Harness />);
    await userEvent.setup().type(box(), ".5");
    expect(box()).toHaveValue("USD 0.5");
  });

  it("keeps the caret beside the digit it was, when a comma appears", async () => {
    render(<Harness initial="1234" />);
    const user = userEvent.setup();
    // "USD 1,234": the caret after "1,2" (position 7). Typing a 9 there makes 12,934.
    await user.type(box(), "9", {
      initialSelectionStart: 7,
      initialSelectionEnd: 7,
    });
    expect(box()).toHaveValue("USD 12,934");
    expect(box().selectionStart).toBe(8);
  });

  it("deletes the digit beside a comma when the comma is what Backspace meets", async () => {
    const seen = vi.fn();
    render(<Harness initial="1234" seen={seen} />);
    // "USD 1,234": the caret right after the comma (position 6).
    await userEvent.setup().type(box(), "{Backspace}", {
      initialSelectionStart: 6,
      initialSelectionEnd: 6,
    });
    expect(box()).toHaveValue("USD 234");
    expect(last(seen)).toBe("234");
  });

  it("deletes the digit after the comma with Delete, the same way", async () => {
    render(<Harness initial="1234" />);
    await userEvent.setup().type(box(), "{Delete}", {
      initialSelectionStart: 5,
      initialSelectionEnd: 5,
    });
    // The caret is just before the comma: Delete takes the digit after it, the 2.
    expect(box()).toHaveValue("USD 134");
  });

  it("deletes digits one at a time from the end, and can be cleared", async () => {
    const seen = vi.fn();
    render(<Harness initial="35000.50" seen={seen} />);
    const user = userEvent.setup();
    await user.type(box(), "{Backspace}");
    expect(box()).toHaveValue("USD 35,000.5");
    await user.type(box(), "{Backspace}{Backspace}");
    expect(box()).toHaveValue("USD 35,000");
    await user.clear(box());
    expect(last(seen)).toBe("");
  });

  it("can be disabled, and shows its error next to it", () => {
    render(<Harness disabled error="Falta el monto." />);
    expect(box()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Falta el monto.");
    expect(box()).toHaveAttribute("aria-invalid", "true");
  });
});
