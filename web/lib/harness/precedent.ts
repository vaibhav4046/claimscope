/**
 * Labelled precedents for similar_claims: TF-IDF cosine over claim narratives.
 *
 * The library holds train-split cases only, so a test claim is never compared with held-out labels.
 * Sentences that match an injection pattern are removed from both sides before indexing and
 * querying, so that wording cannot move a similarity score. The patterns are a tripwire: injected
 * wording they do not match is tokenised like any other text, which the evals measure. Only ids and
 * labels leave this module, never precedent text, which keeps precedents from becoming a second
 * channel for injected instructions.
 */
import type { CaseFile, ClaimType, Typology } from "../contracts";
import type { HarnessData } from "./data";
import { removeInjected } from "./injection";

export interface Neighbour {
  caseId: string;
  similarity: number;
  isFraud: boolean;
  typology: Typology | null;
  claimType: ClaimType;
  ringId: string | null;
}

export interface PrecedentLibrary {
  /** Number of train-split cases indexed. */
  readonly size: number;
  search(text: string, k: number, excludeId?: string): Neighbour[];
}

const STOPWORDS = new Set(
  "a an and are as at be been but by for from had has have he her his i if in into is it its me my of on or our she so that the their them then there they this to was we were what when which while with would you your".split(
    " ",
  ),
);

/** Lower-case words and word pairs, so word order carries some signal. */
export function tokenise(text: string): string[] {
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOPWORDS.has(w));
  const pairs = words.slice(1).map((word, i) => `${words[i]}_${word}`);
  return [...words, ...pairs];
}

type Vector = Map<string, number>;

function termWeights(tokens: readonly string[], idf: ReadonlyMap<string, number>): Vector {
  const counts = new Map<string, number>();
  for (const token of tokens) if (idf.has(token)) counts.set(token, (counts.get(token) ?? 0) + 1);
  const weights: Vector = new Map();
  let norm = 0;
  for (const [token, count] of counts) {
    const weight = (1 + Math.log(count)) * (idf.get(token) ?? 0);
    weights.set(token, weight);
    norm += weight * weight;
  }
  const scale = norm > 0 ? 1 / Math.sqrt(norm) : 0;
  for (const [token, weight] of weights) weights.set(token, weight * scale);
  return weights;
}

/** What is done to claim text before it is tokenised. The product always uses removeInjected. */
export type TextGuard = (text: string) => string;

export function buildPrecedentLibrary(cases: readonly CaseFile[], guard: TextGuard = removeInjected): PrecedentLibrary {
  const precedents = cases.filter((c) => c.split === "train");
  const tokenised = precedents.map((c) => tokenise(guard(c.narrative)));
  const documentFrequency = new Map<string, number>();
  for (const tokens of tokenised) for (const t of new Set(tokens)) documentFrequency.set(t, (documentFrequency.get(t) ?? 0) + 1);
  const idf = new Map<string, number>();
  for (const [token, df] of documentFrequency) idf.set(token, Math.log((precedents.length + 1) / (df + 1)) + 1);

  const postings = new Map<string, Array<[number, number]>>();
  tokenised.forEach((tokens, doc) => {
    for (const [token, weight] of termWeights(tokens, idf)) {
      const list = postings.get(token) ?? [];
      list.push([doc, weight]);
      postings.set(token, list);
    }
  });

  return {
    size: precedents.length,
    search(text, k, excludeId) {
      const query = termWeights(tokenise(guard(text)), idf);
      const scores = new Map<number, number>();
      for (const [token, weight] of query) {
        for (const [doc, docWeight] of postings.get(token) ?? []) scores.set(doc, (scores.get(doc) ?? 0) + weight * docWeight);
      }
      return [...scores]
        .map(([doc, similarity]) => ({ precedent: precedents[doc], similarity }))
        .filter(({ precedent }) => precedent.id !== excludeId)
        .sort((a, b) => b.similarity - a.similarity || a.precedent.id.localeCompare(b.precedent.id))
        .slice(0, k)
        .map(({ precedent, similarity }) => ({
          caseId: precedent.id,
          similarity: Math.min(1, Math.round(similarity * 1e4) / 1e4),
          isFraud: precedent.truth.isFraud,
          typology: precedent.truth.typology,
          claimType: precedent.claimType,
          ringId: precedent.ringId,
        }));
    },
  };
}

const libraries = new WeakMap<readonly CaseFile[], Map<TextGuard, PrecedentLibrary>>();

/** The library for a book and its text guard, built on first use and then reused. */
export function precedentsFor(data: HarnessData): PrecedentLibrary {
  const guard = data.guardText ?? removeInjected;
  const perGuard = libraries.get(data.cases) ?? new Map<TextGuard, PrecedentLibrary>();
  libraries.set(data.cases, perGuard);
  let library = perGuard.get(guard);
  if (library === undefined) {
    library = buildPrecedentLibrary(data.cases, guard);
    perGuard.set(guard, library);
  }
  return library;
}
