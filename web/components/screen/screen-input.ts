import type { ScreenRequest } from "@/lib/contracts";

/** Entity types a person can pick. The contract also allows "unknown", which only list entries use. */
export const SCREEN_ENTITY_TYPES = ["person", "organisation", "vessel", "aircraft"] as const;
export type ScreenEntityType = (typeof SCREEN_ENTITY_TYPES)[number];

export const NAME_MIN = 2;
export const NAME_MAX = 200;
export const YEAR_MIN = 1900;
export const YEAR_MAX = 2100;

export interface ScreenFormValues {
  name: string;
  yearOfBirth: string;
  country: string;
  type: string;
}

export type ScreenField = keyof ScreenFormValues;
export type ScreenErrors = Partial<Record<ScreenField, string>>;
export type ScreenValidation = { ok: true; request: ScreenRequest } | { ok: false; errors: ScreenErrors };

export const EMPTY_SCREEN_FORM: ScreenFormValues = { name: "", yearOfBirth: "", country: "", type: "" };

export const SCREEN_FIELD_ORDER: readonly ScreenField[] = ["name", "yearOfBirth", "country", "type"];
export const SCREEN_FIELD_LABELS: Record<ScreenField, string> = {
  name: "Name",
  yearOfBirth: "Year of birth",
  country: "Country",
  type: "Type",
};

type Check<T> = { value: T } | { error: string };

function checkName(raw: string): Check<string> {
  const name = raw.trim();
  if (name.length === 0) return { error: "Enter the payee name." };
  if (name.length < NAME_MIN) return { error: `Use at least ${NAME_MIN} characters.` };
  if (name.length > NAME_MAX) return { error: `Use ${NAME_MAX} characters or fewer.` };
  return { value: name };
}

/** Every integer the contract accepts (1900 to 2100) has four digits, so the pattern loses nothing. */
function checkYear(raw: string): Check<number | undefined> {
  const text = raw.trim();
  if (text === "") return { value: undefined };
  if (!/^\d{4}$/.test(text)) return { error: "Enter a four-digit year, for example 1975." };
  const year = Number(text);
  if (year < YEAR_MIN || year > YEAR_MAX) return { error: `Use a year from ${YEAR_MIN} to ${YEAR_MAX}.` };
  return { value: year };
}

/** Stricter than the contract (which only checks length 2): letters only, so "G1" is caught here. */
function checkCountry(raw: string): Check<string | undefined> {
  const text = raw.trim();
  if (text === "") return { value: undefined };
  if (!/^[A-Za-z]{2}$/.test(text)) return { error: "Use a two-letter country code, for example GB." };
  return { value: text.toUpperCase() };
}

function checkType(raw: string): Check<ScreenEntityType | undefined> {
  if (raw === "") return { value: undefined };
  const type = SCREEN_ENTITY_TYPES.find((candidate) => candidate === raw);
  return type ? { value: type } : { error: "Choose one of the listed types." };
}

/**
 * Mirrors the ScreenRequest contract field by field so the person sees every problem at once,
 * next to the field, before anything is sent. The server validates again; this is for the reader.
 */
export function validateScreenForm(values: ScreenFormValues): ScreenValidation {
  const name = checkName(values.name);
  const year = checkYear(values.yearOfBirth);
  const country = checkCountry(values.country);
  const type = checkType(values.type);
  if ("error" in name || "error" in year || "error" in country || "error" in type) {
    const errors: ScreenErrors = {
      ...("error" in name && { name: name.error }),
      ...("error" in year && { yearOfBirth: year.error }),
      ...("error" in country && { country: country.error }),
      ...("error" in type && { type: type.error }),
    };
    return { ok: false, errors };
  }
  const request: ScreenRequest = {
    name: name.value,
    ...(year.value !== undefined && { dobYear: year.value }),
    ...(country.value !== undefined && { country: country.value }),
    ...(type.value !== undefined && { type: type.value }),
  };
  return { ok: true, request };
}
