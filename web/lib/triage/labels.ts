import { BANDS, CLAIM_TYPES, CONFORMAL_LABELS, SCENARIO_CODES, TRAP_CATEGORIES } from "@/lib/contracts";
import { humanise } from "@/lib/format";

/** Plain-English names for every filter value on the triage queue and the case file. */
export const CLAIM_TYPE_LABEL: Record<(typeof CLAIM_TYPES)[number], string> = {
  own_damage: "Own damage",
  third_party_injury: "Third-party injury",
  theft: "Theft",
  windscreen: "Windscreen",
};

export const BAND_LABEL: Record<(typeof BANDS)[number], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const CONFORMAL_LABEL: Record<(typeof CONFORMAL_LABELS)[number], string> = {
  flag: "Flag",
  clear: "Clear",
  uncertain: "Uncertain",
};

export function scenarioLabel(code: string): string {
  return humanise(code);
}

export function trapLabel(code: string): string {
  return humanise(code);
}

/** One lookup for the filter chips. Keys are the raw contract values. */
export const FILTER_VALUE_LABELS: Readonly<Record<string, string>> = {
  ...CLAIM_TYPE_LABEL,
  ...BAND_LABEL,
  ...CONFORMAL_LABEL,
  ...Object.fromEntries(TRAP_CATEGORIES.map((code) => [code, trapLabel(code)])),
  ...Object.fromEntries(SCENARIO_CODES.map((code) => [code, scenarioLabel(code)])),
};
