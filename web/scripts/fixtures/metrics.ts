/**
 * Model metrics computed from the fixture cases themselves, on the test split and weighted by
 * sampleWeight so they represent the full test population. Hold-one-typology-out retraining is
 * not possible with hand-built trees, so `holdout` reports plain per-typology recall instead.
 */
import {
  TRAP_CATEGORIES, TYPOLOGIES, type CaseFile, type ModelBundle, type ModelMetrics,
} from "../../lib/contracts";
import { FEATURE_SPECS } from "./features";
import { FIXED_TIME, mean, round } from "./rng";

interface Scored {
  readonly score: number;
  readonly fraud: boolean;
  readonly w: number;
  readonly amount: number;
}

const TOP_PCTS = [1, 2, 5, 10] as const;
const REVIEW_PCTS = [1, 2, 5, 10, 20, 30, 50, 100] as const;
const REVIEW_COST_GBP = 150;
const RECOVERY_SHARE = 0.7;
const MAX_CURVE_POINTS = 40;
const unit = (x: number): number => round(Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0)), 6);
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const ranked = (items: readonly Scored[]): Scored[] => [...items].sort((a, b) => b.score - a.score);

function averagePrecision(items: readonly Scored[]): number {
  const positives = sum(items.filter((i) => i.fraud).map((i) => i.w));
  let seen = 0;
  let caught = 0;
  let total = 0;
  for (const item of ranked(items)) {
    seen += item.w;
    if (!item.fraud) continue;
    caught += item.w;
    total += (item.w / positives) * (caught / seen);
  }
  return positives === 0 ? 0 : total;
}

function rocAuc(items: readonly Scored[]): number {
  const pos = items.filter((i) => i.fraud);
  const neg = items.filter((i) => !i.fraud);
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p.w * n.w * (p.score > n.score ? 1 : p.score === n.score ? 0.5 : 0);
  const pairs = sum(pos.map((p) => p.w)) * sum(neg.map((n) => n.w));
  return pairs === 0 ? 0 : wins / pairs;
}

/** Walks the ranking until `share` of the population weight is reviewed, splitting the boundary claim. */
function reviewTop(items: readonly Scored[], pct: number): { taken: number; caught: number; value: number } {
  const budget = (pct / 100) * sum(items.map((i) => i.w));
  const state = { taken: 0, caught: 0, value: 0 };
  for (const item of ranked(items)) {
    const take = Math.min(item.w, budget - state.taken);
    if (take <= 0) break;
    state.taken += take;
    if (item.fraud) {
      state.caught += take;
      state.value += take * item.amount;
    }
  }
  return state;
}

function topPoints(items: readonly Scored[]): ModelMetrics["models"][number]["top"] {
  const total = sum(items.map((i) => i.w));
  const positives = sum(items.filter((i) => i.fraud).map((i) => i.w));
  return TOP_PCTS.map((topPct) => {
    const { taken, caught } = reviewTop(items, topPct);
    const precision = taken === 0 ? 0 : caught / taken;
    return { topPct, precision: unit(precision), recall: unit(positives === 0 ? 0 : caught / positives), lift: round(positives === 0 ? 0 : precision / (positives / total), 4) };
  });
}

function prCurve(items: readonly Scored[]): { recall: number; precision: number }[] {
  const positives = sum(items.filter((i) => i.fraud).map((i) => i.w));
  const points: { recall: number; precision: number }[] = [];
  let seen = 0;
  let caught = 0;
  for (const item of ranked(items)) {
    seen += item.w;
    if (item.fraud) caught += item.w;
    points.push({ recall: unit(positives === 0 ? 0 : caught / positives), precision: unit(caught / seen) });
  }
  const step = Math.ceil(points.length / MAX_CURVE_POINTS);
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}

type ScoreName = "rules" | "anomaly" | "lightgbm" | "hybrid";
const rulesScore = (c: CaseFile): number => sum(c.scenarios.filter((s) => s.fired).map((s) => s.severity));

const SCORERS: Record<ScoreName, (c: CaseFile) => number> = {
  rules: rulesScore,
  anomaly: (c) => c.risk.anomaly,
  lightgbm: (c) => c.risk.probability,
  hybrid: (c) => 0.5 * c.risk.probability + 0.5 * Math.min(1, rulesScore(c) / 3),
};

const scoredBy = (cases: readonly CaseFile[], name: ScoreName): Scored[] =>
  cases.map((c) => ({ score: SCORERS[name](c), fraud: c.truth.isFraud, w: c.sampleWeight, amount: c.amountClaimed }));

function weightedShare(cases: readonly CaseFile[], predicate: (c: CaseFile) => boolean): number {
  const total = sum(cases.map((c) => c.sampleWeight));
  return total === 0 ? 0 : unit(sum(cases.filter(predicate).map((c) => c.sampleWeight)) / total);
}

function calibrationBins(test: readonly CaseFile[]): ModelMetrics["calibration"] {
  const bins = new Map<number, CaseFile[]>();
  for (const c of test) {
    const bin = Math.min(9, Math.floor(c.risk.probability * 10));
    bins.set(bin, [...(bins.get(bin) ?? []), c]);
  }
  return [...bins].sort(([a], [b]) => a - b).map(([bin, members]) => ({
    bin, n: members.length,
    meanPredicted: unit(mean(members.map((c) => c.risk.probability))),
    observedRate: unit(members.filter((c) => c.truth.isFraud).length / members.length),
  }));
}

function costCurve(test: readonly CaseFile[]): ModelMetrics["costCurve"] {
  const items = scoredBy(test, "lightgbm");
  const fraudValue = sum(items.filter((i) => i.fraud).map((i) => i.w * i.amount));
  return REVIEW_PCTS.map((reviewPct) => {
    const { taken, value } = reviewTop(items, reviewPct);
    return {
      reviewPct, fraudValueCaughtShare: unit(fraudValue === 0 ? 0 : value / fraudValue),
      netSavingGbp: round(RECOVERY_SHARE * value - REVIEW_COST_GBP * taken, 2),
    };
  });
}

function psi(train: readonly number[], recent: readonly number[]): number {
  const sorted = [...train].sort((a, b) => a - b);
  const edges = [...new Set([0.2, 0.4, 0.6, 0.8].map((q) => sorted[Math.floor(q * (sorted.length - 1))]))];
  if (edges.length === 0 || recent.length === 0) return 0;
  const share = (values: readonly number[], bin: number): number => {
    const count = values.filter((v) => edges.filter((e) => v > e).length === bin).length;
    return Math.max(count / values.length, 1e-4);
  };
  return sum(Array.from({ length: edges.length + 1 }, (_, bin) => {
    const a = share(recent, bin);
    const e = share(train, bin);
    return (a - e) * Math.log(a / e);
  }));
}

function drift(cases: readonly CaseFile[]): ModelMetrics["drift"] {
  const train = cases.filter((c) => c.split === "train");
  const recent = cases.filter((c) => c.split === "test" && c.lossDate >= "2024-10-01");
  return FEATURE_SPECS.map(({ name }) => ({
    feature: name, psi: round(psi(train.map((c) => c.features[name]), recent.map((c) => c.features[name])), 4),
  }));
}

function importance(cases: readonly CaseFile[]): ModelMetrics["featureImportance"] {
  return FEATURE_SPECS.map(({ name }) => ({
    feature: name,
    gain: round(mean(cases.map((c) => Math.abs(c.risk.contributions.find((x) => x.feature === name)?.contribution ?? 0))), 4),
  })).sort((a, b) => b.gain - a.gain);
}

function ageBand(c: CaseFile): string {
  if (c.claimant.dobYear === null) return "unknown";
  const age = 2024 - c.claimant.dobYear;
  return age < 35 ? "under 35" : age < 55 ? "35 to 54" : "55 and over";
}

function fairness(test: readonly CaseFile[], high: number): ModelMetrics["fairness"] {
  const rows: ModelMetrics["fairness"] = [];
  const attributes: [string, (c: CaseFile) => string][] = [["age_band", ageBand], ["region", (c) => c.location.policeForce]];
  for (const [attribute, read] of attributes) {
    for (const group of [...new Set(test.map(read))].sort()) {
      const members = test.filter((c) => read(c) === group);
      rows.push({
        attribute, group, n: members.length,
        flagRate: weightedShare(members, (c) => c.risk.probability >= high),
        fraudRate: weightedShare(members, (c) => c.truth.isFraud),
      });
    }
  }
  return rows;
}

function holdout(test: readonly CaseFile[], model: ModelBundle): ModelMetrics["holdout"] {
  const flagged: Record<ScoreName, (c: CaseFile) => boolean> = {
    rules: (c) => c.scenarios.filter((s) => s.fired).length >= 2,
    anomaly: (c) => c.risk.anomaly >= 0.9,
    lightgbm: (c) => c.risk.probability >= model.bands.high,
    hybrid: (c) => SCORERS.hybrid(c) >= model.bands.high,
  };
  return TYPOLOGIES.map((typology) => {
    const members = test.filter((c) => c.truth.typology === typology);
    const recall = Object.fromEntries(
      (Object.keys(flagged) as ScoreName[]).map((name) => [name, unit(members.filter(flagged[name]).length / members.length)]),
    );
    const any = members.filter((c) => Object.values(flagged).some((f) => f(c))).length;
    return { typology, recall, flaggedShare: unit(any / members.length) };
  });
}

function conformalSummary(test: readonly CaseFile[], model: ModelBundle): ModelMetrics["conformal"] {
  const { qhat, alpha } = model.conformal;
  const covers = (c: CaseFile): boolean =>
    c.truth.isFraud ? 1 - c.risk.probability <= qhat : c.risk.probability <= qhat;
  return {
    alpha, coverage: weightedShare(test, covers),
    flagShare: weightedShare(test, (c) => c.risk.conformal === "flag"),
    clearShare: weightedShare(test, (c) => c.risk.conformal === "clear"),
    uncertainShare: weightedShare(test, (c) => c.risk.conformal === "uncertain"),
  };
}

function trapRows(test: readonly CaseFile[], high: number): ModelMetrics["traps"] {
  return TRAP_CATEGORIES.map((trap) => {
    const members = test.filter((c) => c.truth.trap === trap);
    const flagged = members.filter((c) => c.risk.probability >= high).length;
    const fraud = members.filter((c) => c.truth.isFraud).length;
    return {
      trap, n: members.length, flaggedShare: unit(flagged / members.length), fraudRate: unit(fraud / members.length),
      note: `${flagged} of ${members.length} test cases score high or critical; ${fraud} are fraud by construction (synthetic fixture).`,
    };
  });
}

function splitStats(cases: readonly CaseFile[], split: CaseFile["split"]): ModelMetrics["dataset"]["splits"]["train"] {
  const members = cases.filter((c) => c.split === split);
  const dates = members.map((c) => c.lossDate).sort();
  return { n: members.length, fraudRate: unit(members.filter((c) => c.truth.isFraud).length / members.length), from: dates[0], to: dates[dates.length - 1] };
}

export function buildModelMetrics(cases: readonly CaseFile[], model: ModelBundle): ModelMetrics {
  const test = cases.filter((c) => c.split === "test");
  const names = Object.keys(SCORERS) as ScoreName[];
  return {
    generatedAt: FIXED_TIME,
    version: `${model.version}, metrics on the synthetic fixture test split`,
    dataset: {
      claims: cases.length,
      fraudRate: unit(cases.filter((c) => c.truth.isFraud).length / cases.length),
      features: model.features.length,
      trapCases: cases.filter((c) => c.truth.trap !== null).length,
      splits: { train: splitStats(cases, "train"), valid: splitStats(cases, "valid"), test: splitStats(cases, "test") },
    },
    models: names.map((name) => {
      const items = scoredBy(test, name);
      return { name, prAuc: unit(averagePrecision(items)), rocAuc: unit(rocAuc(items)), top: topPoints(items) };
    }),
    prCurves: names.map((model) => ({ model, points: prCurve(scoredBy(test, model)) })),
    calibration: calibrationBins(test),
    costCurve: costCurve(test),
    costAssumptions: { investigationCostGbp: REVIEW_COST_GBP, recoveryShare: RECOVERY_SHARE },
    holdout: holdout(test, model),
    featureImportance: importance(cases),
    drift: drift(cases),
    conformal: conformalSummary(test, model),
    fairness: fairness(test, model.bands.high),
    traps: trapRows(test, model.bands.high),
  };
}
