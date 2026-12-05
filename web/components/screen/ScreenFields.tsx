"use client";

import { Field } from "@/components/ui/Field";
import { humanise } from "@/lib/format";
import { SCREEN_ENTITY_TYPES, SCREEN_FIELD_LABELS } from "./screen-input";

interface ControlProps {
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}

/** Each control carries its field name, so the error summary can find it again by name. */
export function NameField({ value, error, onChange }: ControlProps) {
  return (
    <Field
      label={SCREEN_FIELD_LABELS.name}
      hint="Required. The payee as written on the claim or invoice."
      error={error}
      className="sm:col-span-3"
    >
      {({ id, describedBy, invalid }) => (
        <input
          name="name"
          id={id}
          className="input"
          type="text"
          required
          autoComplete="off"
          spellCheck={false}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export function YearField({ value, error, onChange }: ControlProps) {
  return (
    <Field label={SCREEN_FIELD_LABELS.yearOfBirth} hint="Optional. Four digits, for example 1975." error={error}>
      {({ id, describedBy, invalid }) => (
        <input
          name="yearOfBirth"
          id={id}
          className="input num"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

/** Shows capitals as the person types, so what they see is exactly what is sent. */
export function CountryField({ value, error, onChange }: ControlProps) {
  return (
    <Field label={SCREEN_FIELD_LABELS.country} hint="Optional. Two-letter code, for example GB or RU." error={error}>
      {({ id, describedBy, invalid }) => (
        <input
          name="country"
          id={id}
          className="input num"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
        />
      )}
    </Field>
  );
}

export function TypeField({ value, error, onChange }: ControlProps) {
  return (
    <Field label={SCREEN_FIELD_LABELS.type} hint="Optional. Limits matching to entries of that kind." error={error}>
      {({ id, describedBy, invalid }) => (
        <select
          name="type"
          id={id}
          className="input"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Any type</option>
          {SCREEN_ENTITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {humanise(type)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
