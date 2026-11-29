import { Icon } from "@endosoflow/ui";

/**
 * The lookup button of a document row: a search icon, no text, that becomes a spinner while it works. It sits in
 * the row of the document type and number (`.document-row`), level with their inputs, and the form shows it only
 * when the document can be looked up. The words are in its name and tooltip, for screen readers and for hovering.
 */
export function LookupIconButton({
  label,
  busy,
  onClick,
}: {
  /** What it does, e.g. "Consultar RENIEC y autocompletar". */
  label: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    // The hidden label keeps the button level with the inputs, whatever sits under them (an error, a counter).
    <div className="field lookup-action">
      <span className="field-label" aria-hidden="true">
        &nbsp;
      </span>
      <button
        type="button"
        className="button button-secondary lookup-icon-button"
        onClick={onClick}
        disabled={busy}
        aria-label={busy ? "Consultando…" : label}
        aria-busy={busy}
        title={busy ? "Consultando…" : label}
      >
        {busy ? (
          <span className="spinner" aria-hidden="true" />
        ) : (
          <Icon name="search" size={18} />
        )}
      </button>
    </div>
  );
}
