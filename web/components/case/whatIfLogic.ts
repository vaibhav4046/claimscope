import { BANDS, type Band, type ConformalLabel, type Contribution } from "@/lib/contracts";
import { humanise } from "@/lib/format";

/** Pure rules for the what-if panel: which inputs lead, what counts as a change, how a change reads. */

export const PRIMARY_COUNT = 12;

/** The score the case already has, as the panel receives it. */
export interface WhatIfBaseline {
  probability: number;
  band: Band;
  conformal: ConformalLabel;
  contributions: readonly Contribution[];
}

/** One edited input as sent: the baseline value and the value typed. */
export interface FeatureChange {
  feature: string;
  from: number;
  to: number;
}

export interface FeatureGroups {
  /** The features that moved the baseline score most, largest absolute contribution first. */
  primary: string[];
  /** Everything else, alphabetical. */
  rest: string[];
}

export function groupFeatures(features: Readonly<Record<string, number>>, contributions: readonly Contribution[]): FeatureGroups {
  const ranked = [...contributions]
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution) || a.feature.localeCompare(b.feature))
    .map((item) => item.feature)
    .filter((name, index, all) => Object.hasOwn(features, name) && all.indexOf(name) === index);
  const primary = ranked.slice(0, PRIMARY_COUNT);
  const chosen = new Set(primary);
  const rest = Object.keys(features)
    .filter((name) => !chosen.has(name))
    .sort((a, b) => a.localeCompare(b));
  return { primary, rest };
}

export interface ParsedDrafts {
  /** Only values that differ from the baseline. This is exactly what is sent to the server. */
  overrides: Record<string, number>;
  /** Features whose text is empty or not a finite number. */
  invalid: string[];
}

/** Turns typed text into overrides. A value typed back to its baseline is not a change. */
export function parseDrafts(features: Readonly<Record<string, number>>, drafts: Readonly<Record<string, string>>): ParsedDrafts {
  const overrides: Record<string, number> = {};
  const invalid: string[] = [];
  for (const [name, text] of Object.entries(drafts)) {
    if (!Object.hasOwn(features, name)) continue;
    const value = text.trim() === "" ? Number.NaN : Number(text);
    if (!Number.isFinite(value)) invalid.push(name);
    else if (value !== features[name]) overrides[name] = value;
  }
  return { overrides, invalid };
}

/** Signed change in percentage points, one decimal, with a plain hyphen for the minus. */
export function formatPointsChange(before: number, after: number): string {
  const points = Math.round((after - before) * 1000) / 10;
  if (points === 0) return "0.0 pp";
  return `${points > 0 ? "+" : "-"}${Math.abs(points).toFixed(1)} pp`;
}

export type BandShift = "raised" | "lowered" | "unchanged";

export function bandShift(before: Band, after: Band): BandShift {
  const step = BANDS.indexOf(after) - BANDS.indexOf(before);
  if (step === 0) return "unchanged";
  return step > 0 ? "raised" : "lowered";
}

/** Case-insensitive match on the code name, the readable name and the description. */
export function filterFeatures(
  names: readonly string[],
  query: string,
  descriptions: Readonly<Record<string, string>>,
): string[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [...names];
  return names.filter((name) => `${name} ${humanise(name)} ${descriptions[name] ?? ""}`.toLowerCase().includes(needle));
}
