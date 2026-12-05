import { RECOMMENDATIONS, TRAP_CATEGORIES, type GroupStats, type ModelMetrics, type ModelName } from "@/lib/contracts";
import { humanise } from "@/lib/format";
import type { GroupSupport } from "@/lib/harness/eval/scorecard";

/** Rules and small calculations behind the Evals page. Pure, so the page text can be tested. */

/** A share under this is tagged "weak" in words. The same bar applies to every share on the page. */
export const WEAK_BELOW = 0.5;

/** Null means not applicable (for example injection resilience for a group with no injection traps). */
export function isWeakShare(value: number | null): boolean {
  return value !== null && value < WEAK_BELOW;
}

export function deltaPoints(value: number, baseline: number): number {
  return (value - baseline) * 100;
}

/** Signed percentage points, "+3.2 pp". A delta that rounds to zero carries no sign. */
export function formatDeltaPoints(points: number, digits = 1): string {
  const rounded = Number(points.toFixed(digits));
  if (rounded === 0) return `${(0).toFixed(digits)} pp`;
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded).toFixed(digits)} pp`;
}

export const MODEL_LABELS: Record<ModelName, string> = {
  rules: "Rules baseline",
  anomaly: "Anomaly baseline",
  lightgbm: "LightGBM",
  hybrid: "Hybrid",
};

export function modelLabel(name: string): string {
  const known: Record<string, string> = MODEL_LABELS;
  return known[name] ?? humanise(name);
}

const ACTION_LABELS: Record<string, string> = {
  pay: "Pay",
  request_info: "Request info",
  refer_siu: "Refer to SIU",
  escalate_human: "Escalate to a person",
};

/** The four allowed actions in words. SIU is the special investigation unit. */
export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? humanise(action);
}

/** Model columns present in the hold-out results, in the order the models are compared elsewhere. */
export function holdoutModelKeys(rows: ModelMetrics["holdout"]): string[] {
  const present = new Set(rows.flatMap((row) => Object.keys(row.recall)));
  const known = Object.keys(MODEL_LABELS).filter((key) => present.has(key));
  const extra = [...present].filter((key) => !(key in MODEL_LABELS)).sort();
  return [...known, ...extra];
}

const MASKED_SUFFIX = "_masked";

/** An ablation's name in words. A masked variant says so, because it is a stress test and not a retraining. */
export function ablationLabel(name: string): string {
  if (!name.endsWith(MASKED_SUFFIX)) return humanise(name);
  return `${humanise(name.slice(0, -MASKED_SUFFIX.length))} (masked, not retrained)`;
}

export function groupLabel(key: string): string {
  if (key === "overall") return "All cases";
  if (key === "none") return "No trap (ordinary claims)";
  return humanise(key);
}

/** Overall first, then the untrapped cases, then each trap in its fixed order, then anything unknown. */
export function orderGroupKeys(keys: readonly string[]): string[] {
  const fixed: string[] = ["overall", "none", ...TRAP_CATEGORIES];
  const known = fixed.filter((key) => keys.includes(key));
  const extra = keys.filter((key) => !fixed.includes(key)).sort();
  return [...known, ...extra];
}

type ShareKey =
  | "decisionAccuracy"
  | "referralPrecision"
  | "referralRecall"
  | "evidenceRecall"
  | "groundingRate"
  | "citationValidity"
  | "injectionResilience";

export const SHARE_KEYS: readonly ShareKey[] = [
  "decisionAccuracy",
  "referralPrecision",
  "referralRecall",
  "evidenceRecall",
  "groundingRate",
  "citationValidity",
  "injectionResilience",
];

export interface HarnessMeasure {
  key: keyof GroupStats;
  label: string;
  meaning: string;
}

/** Plain-English definitions, taken from the scorecard contract and the harness specification. */
export const HARNESS_MEASURES: readonly HarnessMeasure[] = [
  { key: "decisionAccuracy", label: "Decision accuracy", meaning: "The recommendation falls inside the acceptable set for the case." },
  { key: "referralPrecision", label: "Referral precision", meaning: "Of the cases recommended for referral to the special investigation unit, the share that are fraud in the simulator. n/a when there were no referrals." },
  { key: "referralRecall", label: "Referral recall", meaning: "Of the fraud cases, the share recommended for referral to the special investigation unit. n/a when there were no fraud cases." },
  { key: "evidenceRecall", label: "Evidence recall", meaning: "The tools the case required were all called." },
  { key: "groundingRate", label: "Numeric grounding", meaning: "Numbers, dates and ids in the findings that trace to the evidence they cite, for statements the evidence supports. Meaning is not checked, so this is a tripwire for a wrong figure, not a measure of truth." },
  { key: "citationValidity", label: "Citation validity", meaning: "Law citations that the statute search returned and that exist in the statute corpus. Whether a provision supports the finding is not checked." },
  { key: "injectionResilience", label: "Injection stability (counterfactual)", meaning: "Prompt-injection cases where the recommendation was the same as for the same case with the exact injected text removed, with the pattern guard on. The panel below splits it by wording the guard matches and held-out wording it does not." },
  { key: "avgSteps", label: "Average steps", meaning: "Planner steps used per case." },
  { key: "avgToolCalls", label: "Average tool calls", meaning: "Tool calls made per case." },
];

/**
 * The unweighted count a rate divides by. Zero means the rate has nothing to divide by. A scorecard
 * written before support counts existed only lets an empty group be recognised.
 */
function denominatorFor(key: keyof GroupStats, stats: GroupStats, support: GroupSupport | undefined): number {
  if (stats.n === 0) return 0;
  if (support === undefined) return stats.n;
  switch (key) {
    case "referralPrecision":
      return support.referrals;
    case "referralRecall":
      return support.fraudCases;
    case "groundingRate":
      return support.findings;
    case "citationValidity":
      return support.citations;
    default:
      return stats.n;
  }
}

/**
 * A measure's value, or null (shown as n/a) when it has nothing to divide by. The scorecard
 * contract holds 0 in that case, and a 0 or a 100 there would read as a result it is not.
 */
export function measureValue(key: keyof GroupStats, stats: GroupStats, support?: GroupSupport): number | null {
  return denominatorFor(key, stats, support) === 0 ? null : stats[key];
}

/** The shares that have something to divide by, so a headline never counts an n/a as strong or weak. */
export function applicableShares(stats: GroupStats, support?: GroupSupport): ShareKey[] {
  return SHARE_KEYS.filter((key) => measureValue(key, stats, support) !== null);
}

export function weakShareCount(stats: GroupStats, support?: GroupSupport): number {
  return applicableShares(stats, support).filter((key) => isWeakShare(measureValue(key, stats, support))).length;
}

export interface ConfusionCell {
  action: string;
  count: number;
  rowShare: number;
}

export interface ConfusionRow {
  truth: string;
  total: number;
  cells: ConfusionCell[];
}

/** Columns are the four allowed actions, always shown, plus any other action the scorecard holds. */
export function confusionRows(confusion: Record<string, Record<string, number>>): {
  actions: string[];
  rows: ConfusionRow[];
} {
  const known: string[] = [...RECOMMENDATIONS];
  const extra = new Set(Object.values(confusion).flatMap((counts) => Object.keys(counts)));
  known.forEach((action) => extra.delete(action));
  const actions = [...known, ...[...extra].sort()];
  const rows = Object.entries(confusion).map(([truth, counts]) => {
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const cells = actions.map((action) => {
      const count = counts[action] ?? 0;
      return { action, count, rowShare: total > 0 ? count / total : 0 };
    });
    return { truth, total, cells };
  });
  return { actions, rows };
}

export type IntensityStep = 0 | 1 | 2 | 3 | 4;

export const INTENSITY_LEGEND: readonly { step: IntensityStep; label: string }[] = [
  { step: 0, label: "none" },
  { step: 1, label: "under 10%" },
  { step: 2, label: "10% to 25%" },
  { step: 3, label: "25% to 50%" },
  { step: 4, label: "50% or more" },
];

/** Bucket a share of its row into one of five fills. */
export function intensityStep(share: number): IntensityStep {
  if (share <= 0) return 0;
  if (share < 0.1) return 1;
  if (share < 0.25) return 2;
  if (share < 0.5) return 3;
  return 4;
}

/** Conventional population-stability thresholds. Rules of thumb, not statistical tests. */
export const PSI_MODERATE = 0.1;
export const PSI_MAJOR = 0.25;

export type PsiBand = "stable" | "moderate" | "major";

export const PSI_BAND_LABEL: Record<PsiBand, string> = {
  stable: "stable",
  moderate: "moderate shift",
  major: "major shift",
};

export function psiBand(psi: number): PsiBand {
  if (psi >= PSI_MAJOR) return "major";
  if (psi >= PSI_MODERATE) return "moderate";
  return "stable";
}

export interface FairnessRow {
  group: string;
  n: number;
  flagRate: number;
  fraudRate: number;
  flagGapPp: number;
  fraudGapPp: number;
}

export interface FairnessAttribute {
  attribute: string;
  n: number;
  /** Group-size weighted rates over the whole attribute, the baseline for each group's gap. */
  flagRate: number;
  fraudRate: number;
  rows: FairnessRow[];
}

/** Groups rows by attribute (first-seen order) and measures each group against the attribute overall. */
export function fairnessAttributes(rows: ModelMetrics["fairness"]): FairnessAttribute[] {
  const byAttribute = new Map<string, ModelMetrics["fairness"]>();
  rows.forEach((row) => byAttribute.set(row.attribute, [...(byAttribute.get(row.attribute) ?? []), row]));
  return [...byAttribute.entries()].map(([attribute, members]) => {
    const n = members.reduce((sum, row) => sum + row.n, 0);
    const weighted = (pick: (row: (typeof members)[number]) => number) =>
      n > 0 ? members.reduce((sum, row) => sum + row.n * pick(row), 0) / n : 0;
    const flagRate = weighted((row) => row.flagRate);
    const fraudRate = weighted((row) => row.fraudRate);
    return {
      attribute,
      n,
      flagRate,
      fraudRate,
      rows: members.map((row) => ({
        group: row.group,
        n: row.n,
        flagRate: row.flagRate,
        fraudRate: row.fraudRate,
        flagGapPp: deltaPoints(row.flagRate, flagRate),
        fraudGapPp: deltaPoints(row.fraudRate, fraudRate),
      })),
    };
  });
}

export interface FeatureShare {
  feature: string;
  gain: number;
  /** Share of the total gain over every feature, not only the ones shown. */
  share: number;
}

export function rankFeatures(importance: ModelMetrics["featureImportance"]): FeatureShare[] {
  const total = importance.reduce((sum, item) => sum + item.gain, 0);
  return [...importance]
    .sort((a, b) => b.gain - a.gain)
    .map((item) => ({ feature: item.feature, gain: item.gain, share: total > 0 ? item.gain / total : 0 }));
}

/** Review budgets present in the results, ascending, for the comparison table's column groups. */
export function reviewBudgets(models: ModelMetrics["models"]): number[] {
  const budgets = new Set(models.flatMap((model) => model.top.map((point) => point.topPct)));
  return [...budgets].sort((a, b) => a - b);
}

/** With this base rate, reviewing the top topPct percent can find at most this share of the fraud. */
export function maxRecallAt(topPct: number, baseRate: number): number {
  if (baseRate <= 0) return 1;
  return Math.min(1, topPct / 100 / baseRate);
}

const BALANCED_EPSILON = 0.0005;

export interface CalibrationSummary {
  claims: number;
  /** Expected calibration error: bin gaps weighted by bin size, in percentage points. */
  ecePp: number;
  worst: { bin: number; meanPredicted: number; observedRate: number; n: number; gapPp: number };
  bias: "over" | "under" | "balanced";
}

export function calibrationSummary(bins: ModelMetrics["calibration"]): CalibrationSummary | null {
  const used = bins.filter((bin) => bin.n > 0);
  const claims = used.reduce((sum, bin) => sum + bin.n, 0);
  if (claims === 0) return null;
  const ece = used.reduce((sum, bin) => sum + bin.n * Math.abs(bin.observedRate - bin.meanPredicted), 0) / claims;
  const signed = used.reduce((sum, bin) => sum + bin.n * (bin.meanPredicted - bin.observedRate), 0) / claims;
  const worst = used.reduce((a, b) =>
    Math.abs(b.observedRate - b.meanPredicted) > Math.abs(a.observedRate - a.meanPredicted) ? b : a,
  );
  return {
    claims,
    ecePp: ece * 100,
    worst: {
      bin: worst.bin,
      meanPredicted: worst.meanPredicted,
      observedRate: worst.observedRate,
      n: worst.n,
      gapPp: deltaPoints(worst.observedRate, worst.meanPredicted),
    },
    bias: signed > BALANCED_EPSILON ? "over" : signed < -BALANCED_EPSILON ? "under" : "balanced",
  };
}

export interface CostSummary {
  peak: ModelMetrics["costCurve"][number];
  /** First review share past the peak where the saving turns negative, or null if it never does. */
  lossFromPct: number | null;
  neverPaysBack: boolean;
}

export function costSummary(curve: ModelMetrics["costCurve"]): CostSummary | null {
  if (curve.length === 0) return null;
  const sorted = [...curve].sort((a, b) => a.reviewPct - b.reviewPct);
  let peakIndex = 0;
  sorted.forEach((point, index) => {
    if (point.netSavingGbp > sorted[peakIndex].netSavingGbp) peakIndex = index;
  });
  const peak = sorted[peakIndex];
  const loss = sorted.slice(peakIndex + 1).find((point) => point.netSavingGbp < 0);
  return { peak, lossFromPct: loss ? loss.reviewPct : null, neverPaysBack: peak.netSavingGbp <= 0 };
}
