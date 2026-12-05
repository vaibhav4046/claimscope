/**
 * Reference implementations of the three library function types, used by the fixture
 * generator and by harness tests so they run without the real aml, law and model libraries.
 * They follow the contracts exactly but are simple: a token-set screener, a plain BM25 search
 * without stemming, and Saabas path attribution over the flattened trees.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LawChunk,
  ModelBundle,
  SanctionsIndex,
  type Band,
  type ConformalLabel,
  type LawHit,
  type ScoreFeaturesFn,
  type ScoreResult,
  type ScreenMatch,
  type ScreenNameFn,
  type SearchLawFn,
} from "../../lib/contracts";

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

function isotonic(model: ModelBundle, x: number): number {
  const { x: xs, y: ys } = model.calibration;
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) {
      const span = xs[i] - xs[i - 1];
      return span === 0 ? ys[i] : ys[i - 1] + ((x - xs[i - 1]) / span) * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

export function bandFor(model: ModelBundle, p: number): Band {
  if (p >= model.bands.critical) return "critical";
  if (p >= model.bands.high) return "high";
  return p >= model.bands.medium ? "medium" : "low";
}

export function conformalFor(model: ModelBundle, p: number): ConformalLabel {
  const includesFraud = 1 - p <= model.conformal.qhat;
  const includesHonest = p <= model.conformal.qhat;
  if (includesFraud && !includesHonest) return "flag";
  return includesHonest && !includesFraud ? "clear" : "uncertain";
}

export function makeReferenceScorer(model: ModelBundle): ScoreFeaturesFn {
  const names = model.features.map((f) => f.name);
  return (features): ScoreResult => {
    const x = names.map((name) => {
      const value = features[name];
      if (value === undefined || !Number.isFinite(value)) throw new Error(`feature ${name} is missing or not finite`);
      return value;
    });
    const parts = new Array<number>(names.length).fill(0);
    for (const tree of model.trees) {
      let node = 0;
      for (;;) {
        const f = tree.splitFeature[node];
        const next = x[f] <= tree.threshold[node] ? tree.leftChild[node] : tree.rightChild[node];
        const childValue = next >= 0 ? tree.internalValue[next] : tree.leafValue[~next];
        parts[f] += childValue - tree.internalValue[node];
        if (next < 0) break;
        node = next;
      }
    }
    const raw = model.bias + parts.reduce((a, b) => a + b, 0);
    const probability = Math.min(1, Math.max(0, isotonic(model, sigmoid(raw))));
    const contributions = names
      .map((feature, i) => ({ feature, value: x[i], contribution: parts[i] }))
      .filter((c) => c.contribution !== 0)
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
    return { raw, probability, band: bandFor(model, probability), conformal: conformalFor(model, probability), contributions };
  };
}


/** The shared name normaliser: lower-case ASCII alphanumeric tokens joined by one space. */
export function normaliseName(name: string): string {
  return (name.toLowerCase().normalize("NFKD").match(/[a-z0-9]+/g) ?? []).join(" ");
}

const dice = (a: readonly string[], b: readonly string[]): number => {
  const setB = new Set(b);
  const shared = new Set(a.filter((t) => setB.has(t))).size;
  const sizes = new Set(a).size + setB.size;
  return sizes === 0 ? 0 : (2 * shared) / sizes;
};

const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;

export function makeReferenceScreener(index: SanctionsIndex): ScreenNameFn {
  return (request) => {
    const query = normaliseName(request.name).split(" ");
    const country = request.country?.toUpperCase();
    const matches: ScreenMatch[] = [];
    for (const entry of index.entries) {
      let best = { score: 0, name: entry.names[0] };
      for (const name of entry.names) {
        const score = dice(query, name.normalised.split(" "));
        if (score > best.score) best = { score, name };
      }
      const dobMatch = request.dobYear === undefined || entry.dobYears.length === 0 ? null : entry.dobYears.includes(request.dobYear);
      const countryMatch = country === undefined || entry.countries.length === 0 ? null : entry.countries.includes(country);
      const score = round4(best.score * (dobMatch === false ? 0.55 : 1) * (countryMatch === false ? 0.8 : 1));
      if (score <= 0.3) continue;
      matches.push({
        entryId: entry.id, list: entry.list, primaryName: entry.primaryName, matchedName: best.name.value,
        matchedKind: best.name.kind, score, reasons: { nameScore: round4(best.score), dobMatch, countryMatch },
        type: entry.type, programs: entry.programs, designatedOn: entry.designatedOn, sourceUrl: entry.sourceUrl,
      });
    }
    matches.sort((a, b) => b.score - a.score);
    const top = matches.slice(0, 10);
    const topScore = top[0]?.score ?? 0;
    return {
      decision: topScore >= 0.85 ? "hit" : topScore >= 0.5 ? "review" : "clear",
      topScore, matches: top, thresholds: { review: 0.5, hit: 0.85 },
    };
  };
}

const STOPWORDS = new Set(["the", "of", "a", "an", "to", "and", "or", "in", "on", "is", "be", "by", "for", "that", "it", "as", "at", "with"]);
export const BM25_K1 = 1.2;
export const BM25_B = 0.75;

/** Lower-case alphanumeric tokens without stopwords. The real law library may stem, this does not. */
export function lawTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export function makeReferenceLawSearch(chunks: readonly LawChunk[]): SearchLawFn {
  const docs = chunks.map((c) => lawTokens(`${c.heading} ${c.text}`));
  const avgLength = docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  for (const doc of docs) for (const t of new Set(doc)) df.set(t, (df.get(t) ?? 0) + 1);
  return (query, k = 5): LawHit[] => {
    const terms = [...new Set(lawTokens(query))];
    const hits: LawHit[] = [];
    docs.forEach((doc, i) => {
      let score = 0;
      const matchedTerms: string[] = [];
      for (const term of terms) {
        const tf = doc.filter((t) => t === term).length;
        if (tf === 0) continue;
        const n = df.get(term) ?? 0;
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
        score += (idf * tf * (BM25_K1 + 1)) / (tf + BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / avgLength));
        matchedTerms.push(term);
      }
      const chunk = chunks[i];
      if (score > 0.5) {
        hits.push({
          chunkId: chunk.id, citation: chunk.citation, heading: chunk.heading, url: chunk.url,
          score: round4(score), snippet: chunk.text.slice(0, 200), matchedTerms,
        });
      }
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, k);
  };
}

export interface ReferenceDeps {
  readonly scoreFeatures: ScoreFeaturesFn;
  readonly screenName: ScreenNameFn;
  readonly searchLaw: SearchLawFn;
}

function readJson(dataDir: string, file: string): unknown {
  return JSON.parse(readFileSync(join(dataDir, file), "utf8"));
}

export function loadReferenceDeps(dataDir: string): ReferenceDeps {
  const model = ModelBundle.parse(readJson(dataDir, "model.json"));
  const sanctions = SanctionsIndex.parse(readJson(dataDir, "sanctions_index.json"));
  const chunks = LawChunk.array().parse(readJson(dataDir, "law_chunks.json"));
  return {
    scoreFeatures: makeReferenceScorer(model),
    screenName: makeReferenceScreener(sanctions),
    searchLaw: makeReferenceLawSearch(chunks),
  };
}
