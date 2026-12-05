import type { SanctionsEntry, ScreenMatch, ScreenRequest, ScreenResult } from "@/lib/contracts";
import type { MatcherConfig } from "./config";
import type { NameIndex } from "./name-index";
import { normaliseName } from "./normalise";
import { type PairScore, prepare, scorePair } from "./similarity";

/**
 * Screening stages. Python twin: Matcher in pipeline/src/claimscope/aml/match.py.
 * Stage 1 generates candidate names. Stage 2 blends three similarity signals and keeps each
 * entry's best name. Stage 3 adjusts by birth year and country: agreement with a value the entry
 * lists raises the score, disagreement lowers it, a missing value changes nothing.
 */
export const MAX_MATCHES = 10;

export interface Scored extends PairScore {
  readonly recordId: number;
}

interface Ranked {
  readonly entryIndex: number;
  readonly nameIndex: number;
  readonly nameScore: number;
  readonly score: number;
  readonly dobMatch: boolean | null;
  readonly countryMatch: boolean | null;
}

export function components(index: NameIndex, config: MatcherConfig, request: ScreenRequest): Scored[] {
  const query = prepare(normaliseName(request.name));
  if (query.tokens.length === 0) return [];
  return index.candidateIds(query, request.type, config).map((recordId) => ({
    recordId,
    ...scorePair(query, index.records[recordId].prepared),
  }));
}

/** Weighted blend of the three signals, capped at 1. */
export function blendNameScore(pair: PairScore, config: MatcherConfig): number {
  const { weights } = config;
  const blended =
    weights.jaroWinkler * pair.jaroWinkler +
    weights.coverage * pair.coverage +
    weights.trigram * pair.trigram;
  return Math.min(1, blended);
}

function adjustment(state: boolean | null, agree: number, disagree: number): number {
  if (state === null) return 0;
  return state ? agree : -disagree;
}

function dobState(entry: SanctionsEntry, request: ScreenRequest): boolean | null {
  if (request.dobYear === undefined || entry.dobYears.length === 0) return null;
  return entry.dobYears.includes(request.dobYear);
}

function countryState(entry: SanctionsEntry, request: ScreenRequest): boolean | null {
  const known = entry.countries.filter((code) => code.length === 2);
  if (request.country === undefined || known.length === 0) return null;
  return known.includes(request.country.toUpperCase());
}

function rank(
  entry: SanctionsEntry,
  entryIndex: number,
  best: { value: number; nameIndex: number },
  request: ScreenRequest,
  config: MatcherConfig,
): Ranked {
  const dob = dobState(entry, request);
  const country = countryState(entry, request);
  const { adjustments } = config;
  let score = best.value;
  score = score + adjustment(dob, adjustments.dobAgree, adjustments.dobDisagree);
  score = score + adjustment(country, adjustments.countryAgree, adjustments.countryDisagree);
  return {
    entryIndex,
    nameIndex: best.nameIndex,
    nameScore: best.value,
    score: Math.min(1, Math.max(0, score)),
    dobMatch: dob,
    countryMatch: country,
  };
}

function compareRanked(entries: readonly SanctionsEntry[]) {
  return (x: Ranked, y: Ranked): number => {
    if (x.score !== y.score) return x.score > y.score ? -1 : 1;
    const a = entries[x.entryIndex].id;
    const b = entries[y.entryIndex].id;
    return a < b ? -1 : a > b ? 1 : 0;
  };
}

function toMatch(entry: SanctionsEntry, ranked: Ranked): ScreenMatch {
  const name = entry.names[ranked.nameIndex];
  return {
    entryId: entry.id,
    list: entry.list,
    primaryName: entry.primaryName,
    matchedName: name.value,
    matchedKind: name.kind,
    score: ranked.score,
    reasons: {
      nameScore: ranked.nameScore,
      dobMatch: ranked.dobMatch,
      countryMatch: ranked.countryMatch,
    },
    type: entry.type,
    programs: entry.programs,
    designatedOn: entry.designatedOn,
    sourceUrl: entry.sourceUrl,
  };
}

export function finish(
  index: NameIndex,
  config: MatcherConfig,
  scored: readonly Scored[],
  request: ScreenRequest,
): ScreenResult {
  const best = new Map<number, { value: number; nameIndex: number }>();
  for (const item of scored) {
    const record = index.records[item.recordId];
    let value = blendNameScore(item, config);
    if (record.kind === "weak_alias") value = value * config.weakAliasFactor;
    const current = best.get(record.entryIndex);
    if (!current || value > current.value || (value === current.value && record.nameIndex < current.nameIndex)) {
      best.set(record.entryIndex, { value, nameIndex: record.nameIndex });
    }
  }
  const ranked = [...best].map(([entryIndex, found]) =>
    rank(index.entries[entryIndex], entryIndex, found, request, config),
  );
  ranked.sort(compareRanked(index.entries));
  const topScore = ranked.length > 0 ? ranked[0].score : 0;
  const { review, hit } = config.thresholds;
  const decision = topScore >= hit ? "hit" : topScore >= review ? "review" : "clear";
  const matches = ranked
    .filter((item) => item.score >= review)
    .slice(0, MAX_MATCHES)
    .map((item) => toMatch(index.entries[item.entryIndex], item));
  return { decision, topScore, matches, thresholds: { review, hit } };
}

export function screenWith(index: NameIndex, config: MatcherConfig, request: ScreenRequest): ScreenResult {
  return finish(index, config, components(index, config, request), request);
}
