import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from "react";

const CONTROLS = new Set(["input", "select", "textarea"]);

/** From this share of the limit on, the counter warns; at the limit it says so. */
const WARN_AT = 0.9;

/**
 * "123 / 2000" under a box that has a limit. It counts what the box counts (UTF-16 units, the same as the
 * browser's own `maxLength`), which is never more than what the server counts, so a text the box accepts is
 * always accepted. Screen readers hear the limit when they enter the box, and a short note only when the
 * limit gets close or is reached (not on every key).
 */
function Counter({
  id,
  used,
  limit,
}: {
  id: string;
  used: number;
  limit: number;
}) {
  const level =
    used >= limit ? "full" : used >= limit * WARN_AT ? "near" : "ok";
  const note =
    level === "full"
      ? `Llegaste al límite de ${limit} caracteres.`
      : level === "near"
        ? "Te estás acercando al límite de caracteres."
        : "";
  return (
    <>
      <span className={`field-count is-${level}`} aria-hidden="true">
        {used} / {limit}
      </span>
      <span className="sr-only" id={id}>
        Máximo {limit} caracteres.
      </span>
      <span className="sr-only" role="status">
        {note}
      </span>
    </>
  );
}

/**
 * A labelled form control with an optional hint or error underneath.
 *
 * When the child is a single input, select or textarea, the label is attached with htmlFor and the hint or
 * error with aria-describedby, so a screen reader announces the label as the name and the message as the
 * description (and the error is marked with aria-invalid). Any other child falls back to a wrapping label.
 */
export function Field({
  label,
  children,
  hint,
  error,
  className = "",
  prefix,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  error?: string;
  className?: string;
  /** A control that sits before the input, in the same row (a country code before a phone number). */
  prefix?: ReactNode;
}) {
  const id = useId();
  const messageId = `${id}-message`;
  const countId = `${id}-count`;
  const classes = `field ${className} ${error ? "has-error" : ""}`.trim();
  const message = error ? (
    <small className="field-error" id={messageId} role="alert">
      {error}
    </small>
  ) : hint ? (
    <small className="field-hint" id={messageId}>
      {hint}
    </small>
  ) : null;

  if (
    isValidElement(children) &&
    typeof children.type === "string" &&
    CONTROLS.has(children.type)
  ) {
    const control = children as ReactElement<Record<string, unknown>>;
    // A box with a limit and a text value gets a counter.
    const limit =
      typeof control.props.maxLength === "number" &&
      typeof control.props.value === "string"
        ? control.props.maxLength
        : undefined;
    const used =
      limit === undefined ? 0 : (control.props.value as string).length;
    const describedBy =
      [message ? messageId : "", limit !== undefined ? countId : ""]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <div className={classes}>
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        {prefix ? (
          <div className="input-group">
            {prefix}
            {cloneElement(control, {
              id,
              "aria-invalid": error ? true : undefined,
              "aria-describedby": describedBy,
            })}
          </div>
        ) : (
          cloneElement(control, {
            id,
            "aria-invalid": error ? true : undefined,
            "aria-describedby": describedBy,
          })
        )}
        {(message || limit !== undefined) && (
          <div className="field-foot">
            {message}
            {limit !== undefined && (
              <Counter id={countId} used={used} limit={limit} />
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <label className={classes}>
      <span className="field-label">{label}</span>
      {children}
      {message}
    </label>
  );
}
