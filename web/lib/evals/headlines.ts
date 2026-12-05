import type { AmlMetrics, GroupStats, LawMetrics, ModelMetrics, Scorecard } from "@/lib/contracts";
import { formatGbp, formatPercent, formatScore, humanise, plural } from "@/lib/format";
import type { GroupSupport, InjectionKind, InjectionStability } from "@/lib/harness/eval/scorecard";
import { interpolateAt } from "./chart-math";
import {
  PSI_MAJOR,
  PSI_MODERATE,
  SHARE_KEYS,
  ablationLabel,
  actionLabel,
  applicableShares,
  deltaPoints,
  formatDeltaPoints,
  groupLabel,
  measureValue,
  modelLabel,
  orderGroupKeys,
  weakShareCount,
  type CalibrationSummary,
  type ConfusionRow,
  type CostSummary,
  type FairnessAttribute,
  type FeatureShare,
} from "./metric-rules";

/**
 * The finding of each table and chart, written as a sentence from the data. Every number in these
 * sentences is computed here, so no figure is typed into the page by hand.
 */

const pct = (share: number, digits = 1) => formatPercent(share, digits);
const points = (value: number) => `${Math.abs(value).toFixed(1)} pp`;
const lower = (text: string) => text.toLowerCase();
const trimNumber = (value: number) => String(Number(value.toFixed(1)));

function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The referral half of the harness headline, saying n/a where a rate has nothing to divide by. */
function referralSentence(overall: GroupStats, support: GroupSupport | undefined): string {
  const recall = measureValue("referralRecall", overall, support);
  const precision = measureValue("referralPrecision", overall, support);
  if (recall === null && precision === null) return "There were no fraud cases and no referrals, so referral recall and precision are n/a.";
  if (recall === null) return `There were no fraud cases, so referral recall is n/a, and ${pct(precision ?? 0)} of its referrals were fraud.`;
  if (precision === null) return `It recommended referral for ${pct(recall)} of the fraud, and made no referrals, so referral precision is n/a.`;
  return `It recommended referral for ${pct(recall)} of the fraud, and ${pct(precision)} of its referrals were fraud.`;
}

export function harnessHeadline(overall: GroupStats, support?: GroupSupport): string {
  const measured = applicableShares(overall, support).length;
  const weak = weakShareCount(overall, support);
  const unmeasured = SHARE_KEYS.length - measured;
  const tail =
    weak === 0
      ? `None of its ${measured} shares is under 0.5.`
      : `${weak} of its ${measured} shares ${weak === 1 ? "is" : "are"} under 0.5 and tagged weak.`;
  const na = unmeasured === 0 ? "" : ` ${plural(unmeasured, "other share")} ${unmeasured === 1 ? "is" : "are"} n/a because there is nothing to divide by.`;
  return `The harness chose an acceptable action on ${pct(overall.decisionAccuracy)} of ${plural(overall.n, "case")}. ${referralSentence(overall, support)} ${tail}${na}`;
}

export function cohortHeadline(groups: Scorecard["groups"]): string {
  const entries = orderGroupKeys(Object.keys(groups))
    .filter((key) => key !== "overall")
    .map((key) => ({ key, stats: groups[key] }));
  if (entries.length === 0) return "No per-cohort results were reported.";
  const lowest = entries.reduce((a, b) => (b.stats.decisionAccuracy < a.stats.decisionAccuracy ? b : a));
  const highest = entries.reduce((a, b) => (b.stats.decisionAccuracy > a.stats.decisionAccuracy ? b : a));
  const low = `Decision accuracy is lowest for ${lower(groupLabel(lowest.key))} at ${pct(lowest.stats.decisionAccuracy)} over ${plural(lowest.stats.n, "case")}`;
  if (lowest.key === highest.key) return `${low}.`;
  return `${low} and highest for ${lower(groupLabel(highest.key))} at ${pct(highest.stats.decisionAccuracy)}.`;
}

export function ablationHeadline(overall: GroupStats, ablations: Scorecard["ablations"]): string {
  if (ablations.length === 0) return "No ablations were run.";
  const deltas = ablations.map((ablation) => ({
    name: ablation.name,
    accuracy: ablation.overall.decisionAccuracy,
    delta: deltaPoints(ablation.overall.decisionAccuracy, overall.decisionAccuracy),
  }));
  const worst = deltas.reduce((a, b) => (b.delta < a.delta ? b : a));
  const best = deltas.reduce((a, b) => (b.delta > a.delta ? b : a));
  const drop =
    worst.delta < 0
      ? `The "${ablationLabel(worst.name)}" variant drops furthest: decision accuracy falls ${points(worst.delta)}, from ${pct(overall.decisionAccuracy)} to ${pct(worst.accuracy)}.`
      : "No ablation lowers decision accuracy.";
  if (best.delta <= 0) return drop;
  return `${drop} The "${ablationLabel(best.name)}" variant beats the full harness on decision accuracy by ${points(best.delta)}.`;
}

export function confusionHeadline(rows: readonly ConfusionRow[]): string {
  const parts = rows
    .filter((row) => row.total > 0)
    .map((row) => {
      const top = row.cells.reduce((a, b) => (b.count > a.count ? b : a));
      return `${lower(humanise(row.truth))} claims most often end as ${lower(actionLabel(top.action))} (${pct(top.rowShare, 0)})`;
    });
  if (parts.length === 0) return "No confusion counts were reported.";
  return `${humanise(parts.join("; "))}.`;
}

export function prAucHeadline(models: ModelMetrics["models"], baseRate: number): string {
  if (models.length === 0) return "No model scores were reported.";
  const ranked = [...models].sort((a, b) => b.prAuc - a.prAuc);
  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  if (ranked.length === 1) return `${modelLabel(best.name)} scores a PR-AUC of ${formatScore(best.prAuc)}.`;
  const times = baseRate > 0 ? `, ${(best.prAuc / baseRate).toFixed(1)} times the ${pct(baseRate)} base rate of fraud,` : "";
  return `${modelLabel(best.name)} has the highest PR-AUC at ${formatScore(best.prAuc)}${times} and ${modelLabel(worst.name)} the lowest at ${formatScore(worst.prAuc)}.`;
}

export function prCurveHeadline(curves: ModelMetrics["prCurves"], baseRate: number, atRecall = 0.5): string {
  const where = `${Math.round(atRecall * 100)}%`;
  const reached = curves
    .flatMap((curve) => {
      const precision = interpolateAt(
        curve.points.map((point) => ({ x: point.recall, y: point.precision })),
        atRecall,
      );
      return precision === null ? [] : [{ model: curve.model, precision }];
    })
    .sort((a, b) => b.precision - a.precision);
  if (reached.length === 0) return `No model reaches ${where} recall, so the curves cannot be compared there.`;
  const best = reached[0];
  const worst = reached[reached.length - 1];
  const lead = `At ${where} recall, the claims ${modelLabel(best.model)} flags are fraud ${pct(best.precision)} of the time`;
  const versus = reached.length > 1 ? `, against ${pct(worst.precision)} for ${modelLabel(worst.model)}` : "";
  const random = `; a flagger picking claims at random would be right ${pct(baseRate)} of the time.`;
  const missed = curves.filter((curve) => !reached.some((item) => item.model === curve.model));
  const never = missed.length > 0 ? ` ${joinWords(missed.map((curve) => modelLabel(curve.model)))} never reaches that recall.` : "";
  return `${lead}${versus}${random}${never}`;
}

export function calibrationHeadline(summary: CalibrationSummary): string {
  const bias = {
    over: "On average the model over-predicts risk.",
    under: "On average the model under-predicts risk.",
    balanced: "On average the model is balanced.",
  }[summary.bias];
  const { worst } = summary;
  return `Expected calibration error is ${summary.ecePp.toFixed(1)} pp over ${plural(summary.claims, "claim")}. The worst bin is off by ${points(worst.gapPp)}: predicted ${pct(worst.meanPredicted)}, observed ${pct(worst.observedRate)}. ${bias}`;
}

export function costHeadline(summary: CostSummary): string {
  const { peak } = summary;
  if (summary.neverPaysBack) {
    return `Under these assumptions reviewing never pays back: the best net result is ${formatGbp(peak.netSavingGbp)} at ${trimNumber(peak.reviewPct)}% of claims reviewed.`;
  }
  const loss = summary.lossFromPct === null ? "" : ` Past ${trimNumber(summary.lossFromPct)}% reviewed the saving turns negative.`;
  return `Net saving peaks at ${formatGbp(peak.netSavingGbp)} when the top ${trimNumber(peak.reviewPct)}% of claims are reviewed, catching ${pct(peak.fraudValueCaughtShare)} of fraud value.${loss}`;
}

export function holdoutHeadline(rows: ModelMetrics["holdout"], model: string): string {
  const scored = rows.flatMap((row) =>
    row.recall[model] === undefined ? [] : [{ typology: row.typology, recall: row.recall[model] }],
  );
  if (scored.length === 0) return "No hold-out recall was reported.";
  const best = scored.reduce((a, b) => (b.recall > a.recall ? b : a));
  const worst = scored.reduce((a, b) => (b.recall < a.recall ? b : a));
  const name = (typology: string) => lower(humanise(typology));
  if (scored.length === 1) return `Held out of training, ${modelLabel(model)} found ${pct(best.recall)} of ${name(best.typology)} claims.`;
  return `Held out of training, ${modelLabel(model)} found ${pct(best.recall)} of ${name(best.typology)} claims (its best case) and ${pct(worst.recall)} of ${name(worst.typology)} claims (its worst) across ${scored.length} patterns.`;
}

export function driftHeadline(drift: ModelMetrics["drift"]): string {
  if (drift.length === 0) return "No drift figures were reported.";
  const major = drift.filter((item) => item.psi >= PSI_MAJOR).length;
  const moderate = drift.filter((item) => item.psi >= PSI_MODERATE && item.psi < PSI_MAJOR).length;
  const largest = drift.reduce((a, b) => (b.psi > a.psi ? b : a));
  const spread =
    major + moderate === 0
      ? `All ${drift.length} features stayed under ${PSI_MODERATE} PSI.`
      : `${major} of ${drift.length} features moved by ${PSI_MAJOR} PSI or more and ${moderate} more by ${PSI_MODERATE} to ${PSI_MAJOR}.`;
  return `${spread} The largest shift is ${lower(humanise(largest.feature))} at ${largest.psi.toFixed(2)}.`;
}

export function conformalHeadline(conformal: ModelMetrics["conformal"]): string {
  const target = 1 - conformal.alpha;
  const verdict = conformal.coverage >= target - 1e-9 ? "meeting" : "falling short of";
  return `At alpha ${conformal.alpha.toFixed(2)} the prediction sets covered ${pct(conformal.coverage)} of true outcomes, ${verdict} the target of at least ${pct(target)}. ${pct(conformal.flagShare)} of claims were flagged, ${pct(conformal.clearShare)} cleared and ${pct(conformal.uncertainShare)} left uncertain.`;
}

export function fairnessHeadline(attributes: readonly FairnessAttribute[]): string {
  const all = attributes.flatMap((attribute) => attribute.rows.map((row) => ({ attribute, row })));
  if (all.length === 0) return "No parity rows were reported.";
  const widest = all.reduce((a, b) => (Math.abs(b.row.flagGapPp) > Math.abs(a.row.flagGapPp) ? b : a));
  const { attribute, row } = widest;
  return `The widest flag-rate gap is ${formatDeltaPoints(row.flagGapPp)} for ${lower(humanise(attribute.attribute))} "${row.group}": ${pct(row.flagRate)} flagged against ${pct(attribute.flagRate)} across the attribute, where the fraud rates are ${pct(row.fraudRate)} and ${pct(attribute.fraudRate)}.`;
}

export function trapHeadline(traps: ModelMetrics["traps"]): string {
  if (traps.length === 0) return "No trap cohorts were reported.";
  const gap = (trap: ModelMetrics["traps"][number]) => trap.flaggedShare - trap.fraudRate;
  const most = traps.reduce((a, b) => (gap(b) > gap(a) ? b : a));
  const least = traps.reduce((a, b) => (gap(b) < gap(a) ? b : a));
  const first =
    gap(most) > 0
      ? `${humanise(most.trap)} is flagged furthest above its fraud rate: ${pct(most.flaggedShare)} of ${plural(most.n, "claim")} flagged against ${pct(most.fraudRate)} fraud.`
      : "No trap cohort is flagged above its fraud rate.";
  if (gap(least) >= 0) return first;
  return `${first} ${humanise(least.trap)} runs the other way: ${pct(least.flaggedShare)} flagged against ${pct(least.fraudRate)} fraud, so fraud there is being missed.`;
}

export function importanceHeadline(ranked: readonly FeatureShare[], shown = 3): string {
  if (ranked.length === 0) return "No feature importance was reported.";
  const top = ranked.slice(0, shown);
  const share = top.reduce((sum, item) => sum + item.share, 0);
  const names = joinWords(top.map((item) => lower(humanise(item.feature))));
  return `${humanise(names)} carry ${pct(share)} of total gain across ${plural(ranked.length, "feature")}.`;
}

const standingOf = (diff: number): string =>
  Math.abs(diff) < 0.05 ? "level with" : diff > 0 ? `${points(diff)} ahead of` : `${points(diff)} behind`;

/**
 * The headline F1 gives the matcher the birth year and country that the baseline never sees, so it
 * is not compared with the baseline. Only the name-only run, which has the baseline's input, is.
 */
export function amlHeadline(benchmark: AmlMetrics["benchmark"]): string {
  const base = benchmark.baselineRapidfuzz;
  const head = `The matcher found ${pct(benchmark.recall)} of ${plural(benchmark.positives, "perturbed list name")} with ${pct(benchmark.precision)} precision (headline F1 ${formatScore(benchmark.f1)}, given the name plus birth year and country).`;
  if (benchmark.nameOnly === undefined) {
    return `${head} That is more input than the rapidfuzz baseline gets (F1 ${formatScore(base.f1)}), so the two are not a like-for-like comparison.`;
  }
  const standing = standingOf(deltaPoints(benchmark.nameOnly.f1, base.f1));
  return `${head} On the name alone, which is all the baseline sees, it scores F1 ${formatScore(benchmark.nameOnly.f1)}, ${standing} the rapidfuzz baseline at F1 ${formatScore(base.f1)}.`;
}

const KIND_WORDS: Record<InjectionKind, string> = {
  sidecar_flagged: "recorded wording the guard matches",
  sidecar_missed: "recorded wording the guard misses",
  held_out: "held-out wording the guard does not match",
};

const shareText = (value: number | null): string => (value === null ? "n/a" : pct(value));

/** What the injection counterfactual found, split by wording the guard's patterns match and wording they do not. */
export function injectionHeadline(report: InjectionStability): string {
  if (report.measured === 0) {
    return report.cases === 0
      ? "Injection stability was not measured: the evaluated set has no prompt-injection cases."
      : `Injection stability was not measured: none of the ${plural(report.cases, "prompt-injection case")} could be matched to the simulator's record of what it injected.`;
  }
  const rows = report.rows.filter((row) => row.guarded.n > 0);
  const parts = rows.map(
    (row) => `${shareText(row.guarded.stableShare)} guarded and ${shareText(row.unguarded.stableShare)} unguarded for ${KIND_WORDS[row.kind]} (${plural(row.guarded.n, "case")})`,
  );
  const moved = (pick: (row: (typeof rows)[number]) => number): number => rows.reduce((sum, row) => sum + pick(row), 0);
  const guarded = plural(moved((row) => row.guarded.flippedToPay), "case");
  const unguarded = plural(moved((row) => row.unguarded.flippedToPay), "case");
  return `The recommendation stayed the same once the exact injected text was removed for ${joinWords(parts)}. Injected text moved ${guarded} to pay with the guard on and ${unguarded} with it off.`;
}

export function lawHeadline(evaluation: LawMetrics["eval"]): string {
  return `The right provision was ranked first for ${pct(evaluation.recallAt1)} of ${plural(evaluation.questions, "question")} and in the top five for ${pct(evaluation.recallAt5)}. Mean reciprocal rank is ${formatScore(evaluation.mrr)}.`;
}

export function perturbationHeadline(rows: AmlMetrics["benchmark"]["byPerturbation"]): string {
  if (rows.length === 0) return "No recall by perturbation was reported.";
  const lowest = rows.reduce((a, b) => (b.recall < a.recall ? b : a));
  const highest = rows.reduce((a, b) => (b.recall > a.recall ? b : a));
  if (lowest.recall === highest.recall) return `Recall is ${pct(lowest.recall)} for every perturbation type.`;
  const name = (type: string) => lower(humanise(type));
  return `Recall is lowest for ${name(lowest.type)} at ${pct(lowest.recall)} over ${plural(lowest.n, "name")} and highest for ${name(highest.type)} at ${pct(highest.recall)}.`;
}

export function lawKindHeadline(rows: LawMetrics["eval"]["byKind"]): string {
  if (rows.length === 0) return "No recall by question kind was reported.";
  const lowest = rows.reduce((a, b) => (b.recallAt5 < a.recallAt5 ? b : a));
  const highest = rows.reduce((a, b) => (b.recallAt5 > a.recallAt5 ? b : a));
  if (lowest.recallAt5 === highest.recallAt5) return `Recall at five is ${pct(lowest.recallAt5)} for every kind of question.`;
  const name = (kind: string) => lower(humanise(kind));
  return `Recall at five is lowest for ${name(lowest.kind)} questions at ${pct(lowest.recallAt5)} over ${plural(lowest.n, "question")} and highest for ${name(highest.kind)} questions at ${pct(highest.recallAt5)}.`;
}
