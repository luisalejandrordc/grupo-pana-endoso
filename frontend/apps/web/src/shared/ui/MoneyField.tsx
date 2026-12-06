import { Field } from "@endosoflow/ui";
import {
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type FocusEvent,
} from "react";
import {
  completeMoneyText,
  formatMoneyInput,
  parseMoneyText,
  positionAfter,
  significantBefore,
} from "../lib/money";

/**
 * An amount in dollars, shown as it is written everywhere else in the product, `USD 35,000.00`, while it is being
 * typed: the currency and the thousands appear as the digits do, and the decimals are completed when the box is
 * left. The form keeps the plain amount (`35000.50`), the only form the server reads. The caret stays by the digit
 * it was beside, even when a comma appears or disappears, and deleting a comma deletes the digit next to it
 * instead of doing nothing.
 */
export function MoneyField({
  label,
  value,
  onChange,
  error,
  hint,
  className,
  disabled,
  placeholder = "USD 0.00",
}: {
  label: string;
  /** The plain amount, as the form keeps it: empty, or `35000`, `35000.5`, `35000.50`. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Where the caret goes after the next render, as "this many digits and dots before it".
  const caret = useRef<number | null>(null);
  const shown = formatMoneyInput(value);

  useLayoutEffect(() => {
    const count = caret.current;
    caret.current = null;
    const element = input.current;
    if (count === null || !element || document.activeElement !== element)
      return;
    const position = positionAfter(shown, count);
    element.setSelectionRange(position, position);
  });

  function change(event: ChangeEvent<HTMLInputElement>) {
    const text = event.target.value;
    let amount = parseMoneyText(text);
    let count = significantBefore(
      text,
      event.target.selectionStart ?? text.length,
    );
    const kind = (event.nativeEvent as InputEvent).inputType;
    // Taking out a comma (or the currency) changes no amount: take out the digit beside it, as the person meant.
    if (
      amount === parseMoneyText(value) &&
      text.length < shown.length &&
      (kind === "deleteContentBackward" || kind === "deleteContentForward")
    ) {
      const at = kind === "deleteContentBackward" ? count - 1 : count;
      if (at >= 0 && at < amount.length) {
        amount = parseMoneyText(amount.slice(0, at) + amount.slice(at + 1));
        count = Math.max(0, at);
      }
    }
    caret.current = count;
    onChange(amount);
  }

  function leave(event: FocusEvent<HTMLInputElement>) {
    // Done typing: the amount gets its two decimals.
    const complete = completeMoneyText(event.target.value);
    if (complete !== value) onChange(complete);
  }

  return (
    <Field label={label} hint={hint} error={error} className={className}>
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={shown}
        disabled={disabled}
        onChange={change}
        onBlur={leave}
      />
    </Field>
  );
}
