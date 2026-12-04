import { Field, Icon } from "@endosoflow/ui";
import { useState } from "react";
import { COUNTRIES, countryByIso, type Country } from "../phone/countries";
import { flagUrl } from "../phone/flags";
import {
  composePhone,
  maxNationalLength,
  parsePhone,
  sanitizeNational,
} from "../phone/phone";

const options = COUNTRIES.map((country) => (
  <option key={country.iso} value={country.iso}>
    {country.name} (+{country.dial})
  </option>
));

/** A country's flag, as a small image (a blank box when there is none, so the code never moves). */
function Flag({ iso }: { iso: string }) {
  const url = flagUrl(iso);
  return url ? (
    <img className="flag" src={url} alt="" width={24} height={16} />
  ) : (
    <span className="flag flag-empty" />
  );
}

/**
 * A phone number with its country: a selector of every country's calling code (Peru, +51, to begin with) and the
 * number. The form keeps one text, in international form (`+51 987654321`), so nothing else changes: the server,
 * the emails and the portal's chat link read it as it is. A number saved before there was a selector shows as a
 * Peruvian one, and a number pasted with its own "+57…" chooses its country by itself.
 */
export function PhoneField({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  disabled,
  className,
}: {
  label: string;
  /** The phone as stored: empty, or international (`+51 987654321`), or an older one without a country. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  // Several countries share a code (+1, +44): which one was chosen is remembered here, since the stored text only
  // has the code.
  const [chosen, setChosen] = useState<Country>(
    () => parsePhone(value).country,
  );
  // What was typed, kept while it still stands for the stored phone, so a space typed at the end is not eaten.
  const [typed, setTyped] = useState<string | null>(null);

  const parsed = parsePhone(value, chosen);
  const country = parsed.country;
  const national =
    typed !== null && composePhone(country, typed) === value
      ? typed
      : parsed.national;

  function pick(iso: string) {
    const next = countryByIso(iso);
    if (!next) return;
    setChosen(next);
    onChange(composePhone(next, national));
  }

  function type(text: string) {
    if (text.trimStart().startsWith("+")) {
      // A pasted international number brings its own country.
      const pasted = parsePhone(text, chosen);
      const clean = sanitizeNational(pasted.national).slice(
        0,
        maxNationalLength(pasted.country),
      );
      setChosen(pasted.country);
      setTyped(clean);
      onChange(composePhone(pasted.country, clean));
      return;
    }
    const clean = sanitizeNational(text).slice(0, maxNationalLength(country));
    setTyped(clean);
    onChange(composePhone(country, clean));
  }

  return (
    <Field
      label={label}
      error={error}
      hint={hint}
      className={className}
      prefix={
        // What is seen is the flag and the code, small; what is under it is the real select, invisible and over all of it,
        // so a click opens the native list (with the names) and the keyboard, screen readers and phones' pickers work.
        <div className="phone-code">
          <span className="phone-code-face" aria-hidden="true">
            <Flag iso={country.iso} />
            <span className="phone-code-dial">+{country.dial}</span>
            <Icon name="chevron-down" size={14} />
          </span>
          <select
            className="phone-code-select"
            aria-label={`País de ${label}`}
            value={country.iso}
            disabled={disabled}
            onChange={(event) => pick(event.target.value)}
          >
            {options}
          </select>
        </div>
      }
    >
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="Número"
        required={required}
        disabled={disabled}
        value={national}
        onChange={(event) => type(event.target.value)}
      />
    </Field>
  );
}
