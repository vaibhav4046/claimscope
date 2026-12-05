import shared from "./shared.json";
import { tokensOf } from "./normalise";

/**
 * String similarity primitives. Python twin: pipeline/src/claimscope/aml/similarity.py.
 * Three signals on normalised text: token-aligned Jaro-Winkler, token-set coverage (Dice over
 * exact tokens) and trigram cosine over the whole name. The order of every floating point
 * operation matches the Python code so both produce bit-identical doubles.
 */
export interface PreparedName {
  readonly normalised: string;
  readonly tokens: readonly string[];
  readonly trigrams: ReadonlyMap<string, number>;
  readonly trigramNorm2: number;
}

export interface PairScore {
  readonly jaroWinkler: number;
  readonly coverage: number;
  readonly trigram: number;
}

const MAX_WINKLER_PREFIX = 4;

const SURROGATE = /[\ud800-\udfff]/;

/** Trigrams over code points, padded like pg_trgm; the surrogate-free path just slices the string. */
export function trigramCounts(text: string): Map<string, number> {
  const padded = `  ${text} `;
  const points = SURROGATE.test(padded) ? Array.from(padded) : null;
  const length = points ? points.length : padded.length;
  const counts = new Map<string, number>();
  for (let start = 0; start + 3 <= length; start++) {
    const gram = points
      ? points[start] + points[start + 1] + points[start + 2]
      : padded.slice(start, start + 3);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

export function prepare(normalised: string): PreparedName {
  const trigrams = trigramCounts(normalised);
  let trigramNorm2 = 0;
  for (const count of trigrams.values()) trigramNorm2 += count * count;
  return { normalised, tokens: tokensOf(normalised), trigrams, trigramNorm2 };
}

/** Jaro-Winkler in [0, 1]: halved transposition count, prefix boost above the threshold. */
export function jaroWinkler(first: string, second: string): number {
  return jaroWinklerChars(Array.from(first), Array.from(second));
}

function jaroWinklerChars(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const flagsA = new Array<boolean>(a.length).fill(false);
  const flagsB = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const high = Math.min(b.length, i + window + 1);
    for (let j = Math.max(0, i - window); j < high; j++) {
      if (!flagsB[j] && a[i] === b[j]) {
        flagsA[i] = true;
        flagsB[j] = true;
        matches++;
        break;
      }
    }
  }
  if (matches === 0) return 0;
  let swaps = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!flagsA[i]) continue;
    while (!flagsB[k]) k++;
    if (a[i] !== b[k]) swaps++;
    k++;
  }
  const transpositions = Math.floor(swaps / 2);
  let jaro = (matches / a.length + matches / b.length + (matches - transpositions) / matches) / 3;
  if (jaro > shared.jaroWinklerBoostThreshold) {
    let prefix = 0;
    const limit = Math.min(MAX_WINKLER_PREFIX, a.length, b.length);
    while (prefix < limit && a[prefix] === b[prefix]) prefix++;
    jaro = jaro + prefix * shared.jaroWinklerPrefixScale * (1 - jaro);
  }
  return jaro;
}

/** Jaro-Winkler, with an initial standing for any token that starts with that letter. */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const aChars = Array.from(a);
  const bChars = Array.from(b);
  const similarity = jaroWinklerChars(aChars, bChars);
  if ((aChars.length === 1 || bChars.length === 1) && aChars[0] === bChars[0]) {
    return Math.max(similarity, shared.initialSimilarity);
  }
  return similarity;
}

interface TokenPair {
  readonly similarity: number;
  readonly i: number;
  readonly j: number;
}

function comparePairs(x: TokenPair, y: TokenPair): number {
  if (x.similarity !== y.similarity) return x.similarity > y.similarity ? -1 : 1;
  return x.i !== y.i ? x.i - y.i : x.j - y.j;
}

/** Greedy one-to-one token pairing, best pair first, ties broken by position. */
export function alignedSimilarities(query: readonly string[], candidate: readonly string[]): number[] {
  const pairs: TokenPair[] = [];
  query.forEach((q, i) => {
    candidate.forEach((c, j) => pairs.push({ similarity: tokenSimilarity(q, c), i, j }));
  });
  pairs.sort(comparePairs);
  const usedQuery = new Set<number>();
  const usedCandidate = new Set<number>();
  const chosen: number[] = [];
  for (const pair of pairs) {
    if (usedQuery.has(pair.i) || usedCandidate.has(pair.j)) continue;
    usedQuery.add(pair.i);
    usedCandidate.add(pair.j);
    chosen.push(pair.similarity);
  }
  return chosen;
}

export function tokenJaroWinkler(query: readonly string[], candidate: readonly string[]): number {
  if (query.length === 0 || candidate.length === 0) return 0;
  let total = 0;
  for (const similarity of alignedSimilarities(query, candidate)) total += similarity;
  return total / Math.max(query.length, candidate.length);
}

export function tokenCoverage(query: readonly string[], candidate: readonly string[]): number {
  const querySet = new Set(query);
  const candidateSet = new Set(candidate);
  if (querySet.size === 0 || candidateSet.size === 0) return 0;
  let common = 0;
  for (const token of querySet) if (candidateSet.has(token)) common++;
  return (2 * common) / (querySet.size + candidateSet.size);
}

export function trigramCosine(query: PreparedName, candidate: PreparedName): number {
  if (query.trigramNorm2 === 0 || candidate.trigramNorm2 === 0) return 0;
  const [small, large] =
    query.trigrams.size <= candidate.trigrams.size
      ? [query.trigrams, candidate.trigrams]
      : [candidate.trigrams, query.trigrams];
  let dot = 0;
  for (const [gram, count] of small) dot += count * (large.get(gram) ?? 0);
  return dot / (Math.sqrt(query.trigramNorm2) * Math.sqrt(candidate.trigramNorm2));
}

export function scorePair(query: PreparedName, candidate: PreparedName): PairScore {
  return {
    jaroWinkler: tokenJaroWinkler(query.tokens, candidate.tokens),
    coverage: tokenCoverage(query.tokens, candidate.tokens),
    trigram: trigramCosine(query, candidate),
  };
}
