import { Icon } from "@endosoflow/ui";

/**
 * "This one already exists", with the way to its record. The card the customer form and the employee form both
 * show under the document, so the person finds out before filling the rest and can go straight to the record.
 */
export function ExistsCard({
  noun,
  name,
  onOpen,
}: {
  /** "cliente" or "colaborador". */
  noun: string;
  name: string;
  onOpen: () => void;
}) {
  return (
    <div className="check-card check-warn" role="status">
      <Icon name="info" size={15} />
      <span>
        <strong>Este {noun} ya está registrado:</strong> {name}.
      </span>
      <button
        type="button"
        className="button button-secondary button-sm"
        onClick={onOpen}
      >
        Abrir ficha
      </button>
    </div>
  );
}

/** The check could not be made (a rate limit, an outage): said once, without blocking, since saving checks again. */
export function ExistenceFailedCard({ message }: { message: string }) {
  return (
    <div className="check-card check-warn" role="status">
      <Icon name="alert" size={15} />
      <span>
        {message} No pudimos comprobar si ya existe; se validará al guardar.
      </span>
    </div>
  );
}
