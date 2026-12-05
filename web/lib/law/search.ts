/**
 * Field-weighted BM25 retrieval over the statute index. This repeats
 * pipeline/src/claimscope/law/bm25.py (Bm25Engine.search_detailed) and query.py (plan_query)
 * operation for operation: the same planned terms in the same order, the same accumulation order
 * and the same tie rule, so rankings are identical. Scores can differ in the last bits because
 * Math.log and math.log are separate implementations, which is why ranking compares scores at
 * 1e-9 resolution.
 *
 * Field weights, k1 and b are baked into the index (see law_index.json), so scoring here does not
 * know about fields. Pure functions over loaded data; reading the files lives in load.ts.
 */

import type { LawChunk, LawHit, LawIndex } from "@/lib/contracts";
import { tokenFor, words } from "./tokens";

/** Weight of a pair of adjacent query terms. Must equal TUNED.phrase_weight in config.py. */
export const PHRASE_WEIGHT = 0.5;
/**
 * Confidence at or above which search answers whatever the score threshold says. Must equal
 * RESCUE_CONFIDENCE in config.py. Both constants are checked against the golden fixture.
 */
export const RESCUE_CONFIDENCE = 1.5;
/** Scores closer than this count as tied; the earlier chunk wins. Equals SCORE_RESOLUTION in bm25.py. */
const SCORE_RESOLUTION = 1e9;

export interface LawData {
  readonly chunks: readonly LawChunk[];
  readonly index: LawIndex;
  /**
   * Top BM25 score below which the search reports that nothing relevant was found, unless the
   * best chunk reaches RESCUE_CONFIDENCE. Fitted on the tune split by the pipeline.
   */
  readonly abstainScore: number;
}

export interface LawSearch {
  /** Empty when abstained. */
  readonly hits: LawHit[];
  readonly abstained: boolean;
  /** Best raw score for the query, 0 when no term matched. */
  readonly topScore: number;
  /**
   * Best score in units of the query's strongest single term (word or word pair). 1 means the
   * best chunk matches about as well as that term alone could; more means several terms match.
   */
  readonly confidence: number;
}

/** One scored term of a query. `surface` is the lowercase words behind a word term, empty for a pair. */
export interface PlanTerm {
  readonly term: string;
  readonly weight: number;
  readonly surface: readonly string[];
}

interface Candidate {
  readonly doc: number;
  score: number;
  readonly terms: string[];
  readonly surface: string[];
}

interface Ranking {
  readonly candidates: Candidate[];
  /** The most any single planned term could add to a score. */
  readonly strongest: number;
}

const SNIPPET_WORDS = 40;
const SNIPPET_LEAD_WORDS = 8;

/**
 * The terms a query is scored on: each distinct index term in first-occurrence order with weight
 * 1, then each distinct pair of adjacent terms, joined by an underscore, with the phrase weight.
 */
export function planQuery(query: string, phraseWeight: number = PHRASE_WEIGHT): PlanTerm[] {
  const tokens: string[] = [];
  const surfaces = new Map<string, string[]>();
  for (const word of words(query)) {
    const term = tokenFor(word);
    if (term === null) continue;
    tokens.push(term);
    const surface = word.toLowerCase();
    const known = surfaces.get(term);
    if (known === undefined) surfaces.set(term, [surface]);
    else if (!known.includes(surface)) known.push(surface);
  }
  const plan: PlanTerm[] = [...surfaces].map(([term, surface]) => ({ term, weight: 1, surface }));
  if (phraseWeight > 0) {
    const pairs = new Set(tokens.slice(1).map((token, i) => `${tokens[i]}_${token}`));
    for (const term of pairs) plan.push({ term, weight: phraseWeight, surface: [] });
  }
  return plan;
}

function addGain(candidates: Map<number, Candidate>, doc: number, gain: number, item: PlanTerm): void {
  const known = candidates.get(doc);
  if (known === undefined) {
    const matched = item.surface.length > 0;
    candidates.set(doc, {
      doc,
      score: gain,
      terms: matched ? [item.term] : [],
      surface: [...item.surface],
    });
    return;
  }
  known.score += gain;
  if (item.surface.length > 0) {
    known.terms.push(item.term);
    known.surface.push(...item.surface);
  }
}

/** Best first; scores equal at 1e-9 resolution fall back to the earlier chunk. */
function ordered(candidates: ReadonlyMap<number, Candidate>): Candidate[] {
  const keyed = [...candidates.values()].map((candidate) => ({
    candidate,
    key: -Math.floor(candidate.score * SCORE_RESOLUTION + 0.5),
  }));
  keyed.sort((a, c) => a.key - c.key || a.candidate.doc - c.candidate.doc);
  return keyed.map(({ candidate }) => candidate);
}

function rank(index: LawIndex, plan: readonly PlanTerm[]): Ranking {
  const { k1, b } = index.params;
  const candidates = new Map<number, Candidate>();
  let strongest = 0;
  for (const item of plan) {
    // hasOwn: a query word such as "constructor" must not resolve to an inherited property.
    if (!Object.hasOwn(index.postings, item.term)) continue;
    const posting = index.postings[item.term];
    const df = posting.length;
    const idf = Math.log(1 + (index.docCount - df + 0.5) / (df + 0.5));
    const scale = item.weight * idf;
    strongest = Math.max(strongest, scale * (k1 + 1));
    for (const [doc, frequency] of posting) {
      const norm = k1 * (1 - b + (b * index.docLengths[doc]) / index.avgDocLength);
      addGain(candidates, doc, (scale * (frequency * (k1 + 1))) / (frequency + norm), item);
    }
  }
  return { candidates: ordered(candidates), strongest };
}

/** About 40 words of the chunk starting a little before the first word that matched the query. */
export function snippetFor(text: string, matchedTerms: readonly string[]): string {
  const wanted = new Set(matchedTerms);
  const tokens = text.split(/\s+/).filter(Boolean);
  const first = tokens.findIndex((token) =>
    words(token).some((word) => {
      const term = tokenFor(word);
      return term !== null && wanted.has(term);
    }),
  );
  const latestStart = Math.max(0, tokens.length - SNIPPET_WORDS);
  const start = Math.min(Math.max(0, first - SNIPPET_LEAD_WORDS), latestStart);
  const end = Math.min(tokens.length, start + SNIPPET_WORDS);
  const body = tokens.slice(start, end).join(" ");
  return `${start > 0 ? "... " : ""}${body}${end < tokens.length ? " ..." : ""}`;
}

function toHit(chunk: LawChunk, candidate: Candidate): LawHit {
  return {
    chunkId: chunk.id,
    citation: chunk.citation,
    heading: chunk.heading,
    url: chunk.url,
    score: candidate.score,
    snippet: snippetFor(chunk.text, candidate.terms),
    matchedTerms: candidate.surface,
  };
}

export function searchData(data: LawData, query: string, k: number): LawSearch {
  if (!Number.isInteger(k) || k < 1) throw new RangeError(`k must be a positive integer, got ${k}`);
  const { candidates, strongest } = rank(data.index, planQuery(query));
  const topScore = candidates[0]?.score ?? 0;
  const confidence = strongest > 0 ? topScore / strongest : 0;
  const abstained = topScore < data.abstainScore && confidence < RESCUE_CONFIDENCE;
  const hits = abstained ? [] : candidates.slice(0, k).map((hit) => toHit(data.chunks[hit.doc], hit));
  return { hits, abstained, topScore, confidence };
}
