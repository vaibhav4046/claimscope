/**
 * AML and law metrics for the fixtures, computed by running the reference screener and the
 * reference BM25 search over small hand-made benchmarks. Latency is not measured here because
 * wall-clock numbers would make the fixture bytes differ between runs.
 */
import type { AmlMetrics, LawChunk, LawMetrics, SanctionsIndex, ScreenRequest } from "../../lib/contracts";
import { normaliseName } from "../../tests/fixtures/reference-deps";
import type { ScreenNameFn, SearchLawFn } from "../../lib/contracts";
import { COLLISION_NAMES, FIRST_NAMES, SURNAMES } from "./pools";
import { FIXED_TIME, round } from "./rng";

type Perturbation = (name: string) => string;

const PERTURBATIONS: readonly (readonly [string, Perturbation])[] = [
  ["exact", (n) => n],
  ["case", (n) => n.toUpperCase()],
  ["reorder", (n) => n.split(" ").reverse().join(" ")],
  ["typo", (n) => n.replace(/^(\w{3})\w/, "$1")],
  ["initial", (n) => n.replace(/^(\w)\w*/, "$1")],
];

interface Query {
  readonly request: ScreenRequest;
  readonly kind: string;
  readonly entryId: string | null;
}

function positives(index: SanctionsIndex): Query[] {
  return index.entries.flatMap((entry) =>
    PERTURBATIONS.map(([kind, perturb]): Query => ({
      kind, entryId: entry.id,
      request: {
        name: perturb(entry.primaryName),
        ...(entry.dobYears.length > 0 ? { dobYear: entry.dobYears[0] } : {}),
        ...(entry.countries.length > 0 ? { country: entry.countries[0] } : {}),
      },
    })),
  );
}

function negatives(): Query[] {
  return FIRST_NAMES.map((first, i): Query => ({
    kind: "negative", entryId: null, request: { name: `${first} ${SURNAMES[(i * 5 + 3) % SURNAMES.length]}`, dobYear: 1970 + i, country: "GB" },
  }));
}

function hardNegatives(): Query[] {
  return COLLISION_NAMES.flatMap(({ name, listedYear }) =>
    [listedYear + 9, listedYear - 14].map((dobYear): Query => ({ kind: "hard", entryId: null, request: { name, dobYear, country: "GB" } })),
  );
}

const prf = (tp: number, fp: number, positiveCount: number): { precision: number; recall: number; f1: number } => {
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = positiveCount === 0 ? 0 : tp / positiveCount;
  return { precision: round(precision, 4), recall: round(recall, 4), f1: round(precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall), 4) };
};

export function buildAmlMetrics(index: SanctionsIndex, screen: ScreenNameFn): AmlMetrics {
  const pos = positives(index);
  const neg = negatives();
  const hard = hardNegatives();
  const hit = (q: Query): boolean => {
    const result = screen(q.request);
    return result.decision !== "clear" && result.matches[0]?.entryId === q.entryId;
  };
  const known = new Set(index.entries.flatMap((e) => e.names.map((n) => n.normalised)));
  const exact = (q: Query): boolean => known.has(normaliseName(q.request.name));
  const tp = pos.filter(hit).length;
  const fp = neg.filter((q) => screen(q.request).decision !== "clear").length;
  const baselineTp = pos.filter(exact).length;
  const baselineFp = neg.filter(exact).length;
  return {
    generatedAt: FIXED_TIME,
    entries: index.entries.length,
    names: index.entries.reduce((sum, e) => sum + e.names.length, 0),
    thresholds: { review: 0.5, hit: 0.85 },
    benchmark: {
      positives: pos.length,
      negatives: neg.length,
      ...prf(tp, fp, pos.length),
      byPerturbation: PERTURBATIONS.map(([type]) => {
        const group = pos.filter((q) => q.kind === type);
        return { type, n: group.length, recall: round(group.filter(hit).length / group.length, 4) };
      }),
      // The field name is fixed by the contract. The fixture baseline is exact normalised-name equality.
      baselineRapidfuzz: prf(baselineTp, baselineFp, pos.length),
      hardNegatives: {
        n: hard.length,
        falsePositiveRate: round(hard.filter((q) => screen(q.request).decision === "hit").length / hard.length, 4),
      },
    },
    latencyMs: { p50: 0, p95: 0 },
  };
}

const QUESTIONS: readonly (readonly [string, string, string])[] = [
  ["dishonestly makes a false representation to make a gain", "ukpga-2006-35:s.2", "offence"],
  ["maximum imprisonment for fraud ten years", "ukpga-2006-35:s.1", "offence"],
  ["insurer not liable to pay a fraudulent claim and may terminate the contract", "ukpga-2015-4:s.12", "insurance_remedy"],
  ["whiplash injury tariff damages duration of the injury", "ukpga-2018-29:s.3", "tariff"],
  ["must not use a motor vehicle on a road without third-party insurance", "ukpga-1988-52:s.143", "compulsory_insurance"],
  ["arrangement facilitating acquisition of criminal property", "ukpga-2002-29:s.328", "money_laundering"],
];

export function buildLawMetrics(chunks: readonly LawChunk[], search: SearchLawFn): LawMetrics {
  const ranks = QUESTIONS.map(([query, gold]) => {
    const position = search(query, 5).findIndex((hit) => hit.chunkId === gold);
    return position === -1 ? null : position + 1;
  });
  const within = (k: number): number => round(ranks.filter((r) => r !== null && r <= k).length / ranks.length, 4);
  const kinds = [...new Set(QUESTIONS.map(([, , kind]) => kind))];
  const acts = new Map<string, { actId: string; title: string; chunks: number }>();
  for (const c of chunks) acts.set(c.actId, { actId: c.actId, title: c.actTitle, chunks: (acts.get(c.actId)?.chunks ?? 0) + 1 });
  return {
    generatedAt: FIXED_TIME,
    chunks: chunks.length,
    acts: [...acts.values()],
    eval: {
      questions: QUESTIONS.length,
      recallAt1: within(1), recallAt3: within(3), recallAt5: within(5),
      mrr: round(ranks.reduce<number>((sum, r) => sum + (r === null ? 0 : 1 / r), 0) / ranks.length, 4),
      byKind: kinds.map((kind) => {
        const idx = QUESTIONS.flatMap(([, , k], i) => (k === kind ? [i] : []));
        return { kind, n: idx.length, recallAt5: round(idx.filter((i) => ranks[i] !== null).length / idx.length, 4) };
      }),
    },
    abstainScore: 0.5,
  };
}
