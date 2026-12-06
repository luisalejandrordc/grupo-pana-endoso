import { Field, Icon } from "@endosoflow/ui";
import { COUNTRIES, countryByName } from "../phone/countries";
import { Flag } from "./Flag";

const options = COUNTRIES.map((country) => (
  <option key={country.iso} value={country.name}>
    {country.name}
  </option>
));

/**
 * A country, chosen from the list instead of written: nationalities are written in many ways ("Peruana",
 * "peruano", "Perú"), and which one depends even on the person's gender, so what is kept is the country's name.
 * The flag and the name are drawn, and the real select lies invisible over them (as in the phone's country), so
 * a click opens the native list, typing a name jumps to it, and keyboards, screen readers and phones' pickers work.
 * A value saved before this selector, which is not a country's name (`Peruana`), is shown as it is, marked as a
 * previous value, until a country is chosen.
 */
export function CountryField({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  disabled,
  className,
  placeholder = "Selecciona un país",
}: {
  label: string;
  /** The country's name, or an older text, or empty. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const country = countryByName(value);
  const previous = value.trim() !== "" && !country;
  // What the select holds: the country's own name (written however it was stored), or the older text.
  const selected = country ? country.name : previous ? value : "";

  return (
    <Field label={label} error={error} hint={hint} className={className}>
      <div className="country-box">
        <span className="country-face" aria-hidden="true">
          {country && <Flag iso={country.iso} />}
          <span
            className={`country-name${country || previous ? "" : " is-placeholder"}`}
          >
            {country ? country.name : previous ? value : placeholder}
          </span>
          <Icon name="chevron-down" size={14} />
        </span>
        <select
          className="country-select"
          aria-label={label}
          aria-invalid={error ? true : undefined}
          required={required}
          disabled={disabled}
          value={selected}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{placeholder}</option>
          {previous && <option value={value}>{value} (valor anterior)</option>}
          {options}
        </select>
      </div>
    </Field>
  );
}
