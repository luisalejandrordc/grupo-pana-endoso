import { Icon } from "@endosoflow/ui";
import { useCustomer } from "../customers/queries";
import { parsePhone } from "../../shared/phone/phone";
import { Flag } from "../../shared/ui/Flag";
import type { ApiSale } from "./api";

/**
 * The customer of a sale: the name and the document the sale was made with, and how to reach them (the phone with
 * its country, the email and, for an organization, the person to ask for). The sale only carries the first two, so
 * the contact is read from the customer's record. If it cannot be read (it is not the viewer's to see) the card
 * simply stays as it was; the sale never waits on it or complains about it.
 */
export function CustomerCard({ customer }: { customer: ApiSale["customer"] }) {
  const record = useCustomer(customer.id);
  const found = record.data;
  const contactPerson = found
    ? [found.contactFirstName, found.contactLastName].filter(Boolean).join(" ")
    : "";
  const phone = found?.phone ? parsePhone(found.phone) : null;
  const international = !!found?.phone?.trim().startsWith("+");

  return (
    <section className="side-card" aria-labelledby="sale-customer">
      <h3 id="sale-customer">Cliente</h3>
      <p className="side-name">{customer.name}</p>
      <p className="side-sub">
        {customer.documentType} {customer.documentNumber}
      </p>

      {record.isPending && (
        <div className="side-contact" aria-busy="true" role="status">
          <span className="sr-only">Cargando los datos de contacto…</span>
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line" />
        </div>
      )}

      {found && (found.phone || found.email || contactPerson) && (
        <ul className="side-contact" aria-label="Datos de contacto">
          {contactPerson && (
            <li>
              <Icon name="user" size={15} />
              <span>
                {contactPerson}
                {found.contactJobTitle && (
                  <span className="side-sub"> · {found.contactJobTitle}</span>
                )}
              </span>
            </li>
          )}
          {found.phone && (
            <li>
              {international && phone ? (
                <Flag iso={phone.country.iso} />
              ) : (
                <Icon name="phone" size={15} />
              )}
              <a href={`tel:${found.phone.replace(/[^\d+]/g, "")}`}>
                {found.phone}
              </a>
            </li>
          )}
          {found.email && (
            <li>
              <Icon name="mail" size={15} />
              <a href={`mailto:${found.email}`}>{found.email}</a>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
