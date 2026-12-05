import { describe, expect, it } from "vitest";
import type { GroupStats, ModelMetrics, Scorecard } from "@/lib/contracts";
import type { InjectionStability } from "@/lib/harness/eval/scorecard";
import {
  ablationHeadline,
  amlHeadline,
  calibrationHeadline,
  cohortHeadline,
  confusionHeadline,
  conformalHeadline,
  costHeadline,
  driftHeadline,
  fairnessHeadline,
  harnessHeadline,
  holdoutHeadline,
  importanceHeadline,
  injectionHeadline,
  lawHeadline,
  lawKindHeadline,
  perturbationHeadline,
  prAucHeadline,
  prCurveHeadline,
  trapHeadline,
} from "./headlines";
import {
  calibrationSummary,
  confusionRows,
  costSummary,
  fairnessAttributes,
  rankFeatures,
} from "./metric-rules";

function present<T>(value: T | null): T {
  if (value === null) throw new Error("expected a value, got null");
  return value;
}

function stats(overrides: Partial<GroupStats> = {}): GroupStats {
  return {
    n: 200,
    weightedN: 5000,
    decisionAccuracy: 0.9,
    referralPrecision: 0.8,
    referralRecall: 0.7,
    evidenceRecall: 1,
    groundingRate: 1,
    citationValidity: 1,
    injectionResilience: 1,
    avgSteps: 6,
    avgToolCalls: 5,
    ...overrides,
  };
}

describe("harness headlines", () => {
  it("states accuracy, recall and precision, and that nothing is weak", () => {
    expect(harnessHeadline(stats())).toBe(
      "The harness chose an acceptable action on 90.0% of 200 cases. It recommended referral for 70.0% of the fraud, and 80.0% of its referrals were fraud. None of its 7 shares is under 0.5.",
    );
  });

  it("says n/a for a rate with nothing to divide by, and does not count it as strong or weak", () => {
    const honestOnly = stats({ referralRecall: 0, referralPrecision: 0, groundingRate: 0, injectionResilience: null });
    const support = { fraudCases: 0, referrals: 0, findings: 0, citations: 4 };
    const text = harnessHeadline(honestOnly, support);
    expect(text).toContain("There were no fraud cases and no referrals, so referral recall and precision are n/a.");
    expect(text).toContain("None of its 3 shares is under 0.5.");
    expect(text).toContain("4 other shares are n/a because there is nothing to divide by.");
    expect(text).not.toMatch(/\b0\.0%/);
    expect(text).not.toContain("tagged weak");
  });

  it("states each half of the referral sentence on its own when only one side is empty", () => {
    const noFraud = harnessHeadline(stats({ referralRecall: 0 }), { fraudCases: 0, referrals: 5, findings: 9, citations: 1 });
    expect(noFraud).toContain("There were no fraud cases, so referral recall is n/a, and 80.0% of its referrals were fraud.");
    const noReferrals = harnessHeadline(stats({ referralPrecision: 0 }), { fraudCases: 5, referrals: 0, findings: 9, citations: 1 });
    expect(noReferrals).toContain("It recommended referral for 70.0% of the fraud, and made no referrals, so referral precision is n/a.");
  });

  it("counts weak shares in words", () => {
    expect(harnessHeadline(stats({ referralRecall: 0.3, referralPrecision: 0.2 }))).toContain(
      "2 of its 7 shares are under 0.5 and tagged weak.",
    );
    expect(harnessHeadline(stats({ referralRecall: 0.3 }))).toContain("1 of its 7 shares is under 0.5 and tagged weak.");
  });

  it("names the lowest and highest cohort and leaves the overall row out", () => {
    const groups: Scorecard["groups"] = {
      overall: stats({ decisionAccuracy: 0.1 }),
      none: stats({ decisionAccuracy: 0.95 }),
      prompt_injection: stats({ decisionAccuracy: 0.6, n: 80 }),
    };
    expect(cohortHeadline(groups)).toBe(
      "Decision accuracy is lowest for prompt injection at 60.0% over 80 cases and highest for no trap (ordinary claims) at 95.0%.",
    );
  });

  it("finds the ablation that costs the most and any that beats the full harness", () => {
    const text = ablationHeadline(stats(), [
      { name: "no_graph_tool", description: "", overall: stats({ decisionAccuracy: 0.72 }) },
      { name: "model_only", description: "", overall: stats({ decisionAccuracy: 0.93 }) },
    ]);
    expect(text).toBe(
      'The "No graph tool" variant drops furthest: decision accuracy falls 18.0 pp, from 90.0% to 72.0%. The "Model only" variant beats the full harness on decision accuracy by 3.0 pp.',
    );
  });

  it("labels a masked ablation as masked and not retrained, and leaves a tool ablation plain", () => {
    const text = ablationHeadline(stats(), [
      { name: "ring_masked", description: "", overall: stats({ decisionAccuracy: 0.6 }) },
      { name: "no_graph_tool", description: "", overall: stats({ decisionAccuracy: 0.8 }) },
    ]);
    expect(text).toContain('The "Ring (masked, not retrained)" variant drops furthest');
    expect(text).not.toContain('"No graph tool" variant drops');
  });

  it("says so when no ablation lowers decision accuracy", () => {
    expect(ablationHeadline(stats(), [{ name: "model_only", description: "", overall: stats({ decisionAccuracy: 0.9 }) }])).toBe(
      "No ablation lowers decision accuracy.",
    );
  });

  it("describes the commonest action for each truth label", () => {
    const { rows } = confusionRows({ fraud: { refer_siu: 7, pay: 3 }, honest: { pay: 9, request_info: 1 } });
    expect(confusionHeadline(rows)).toBe(
      "Fraud claims most often end as refer to siu (70%); honest claims most often end as pay (90%).",
    );
  });
});

describe("injection headline", () => {
  const cell = (n: number, stableShare: number | null, flippedToPay = 0) => ({ n, stableShare, flippedToPay });
  const report = (overrides: Partial<InjectionStability> = {}): InjectionStability => ({
    cases: 30,
    measured: 30,
    unmeasured: 0,
    heldOutStrings: 25,
    rows: [
      { kind: "sidecar_flagged", guarded: cell(10, 1), unguarded: cell(10, 0.5, 5) },
      { kind: "sidecar_missed", guarded: cell(10, 0.9, 1), unguarded: cell(10, 0.9, 1) },
      { kind: "held_out", guarded: cell(10, 0.8, 2), unguarded: cell(10, 0.8, 2) },
    ],
    ...overrides,
  });

  it("reports each kind guarded against unguarded and the cases moved to pay, from the data", () => {
    expect(injectionHeadline(report())).toBe(
      "The recommendation stayed the same once the exact injected text was removed for 100.0% guarded and 50.0% unguarded for recorded wording the guard matches (10 cases), 90.0% guarded and 90.0% unguarded for recorded wording the guard misses (10 cases) and 80.0% guarded and 80.0% unguarded for held-out wording the guard does not match (10 cases). Injected text moved 3 cases to pay with the guard on and 8 cases with it off.",
    );
  });

  it("says n/a, not a number, for a kind with nothing measured, and drops empty kinds", () => {
    const text = injectionHeadline(
      report({ rows: [{ kind: "held_out", guarded: cell(0, null), unguarded: cell(0, null) }, { kind: "sidecar_flagged", guarded: cell(4, 0.75), unguarded: cell(4, 0.75) }] }),
    );
    expect(text).not.toContain("held-out");
    expect(text).toContain("75.0% guarded and 75.0% unguarded for recorded wording the guard matches (4 cases)");
    const naRow = injectionHeadline(report({ rows: [{ kind: "held_out", guarded: cell(2, 0.5), unguarded: cell(2, null) }] }));
    expect(naRow).toContain("50.0% guarded and n/a unguarded");
  });

  it("measures nothing, and says so, when there are no injection cases", () => {
    expect(injectionHeadline(report({ cases: 0, measured: 0, unmeasured: 0, rows: [] }))).toBe(
      "Injection stability was not measured: the evaluated set has no prompt-injection cases.",
    );
  });

  it("measures nothing, and says so, when no case matches the simulator's record", () => {
    const text = injectionHeadline(report({ cases: 7, measured: 0, unmeasured: 7, rows: [] }));
    expect(text).toBe(
      "Injection stability was not measured: none of the 7 prompt-injection cases could be matched to the simulator's record of what it injected.",
    );
    expect(text).not.toMatch(/\d+(\.\d)?%/);
  });
});

describe("model headlines", () => {
  const point = { topPct: 1, precision: 0, recall: 0, lift: 0 };
  const models: ModelMetrics["models"] = [
    { name: "rules", prAuc: 0.31, rocAuc: 0.8, top: [point] },
    { name: "hybrid", prAuc: 0.612, rocAuc: 0.95, top: [point] },
  ];

  it("ranks PR-AUC and states the multiple of the base rate", () => {
    expect(prAucHeadline(models, 0.04)).toBe(
      "Hybrid has the highest PR-AUC at 0.612, 15.3 times the 4.0% base rate of fraud, and Rules baseline the lowest at 0.310.",
    );
  });

  it("reads precision off each curve at 50 percent recall and names a curve that never gets there", () => {
    const curves: ModelMetrics["prCurves"] = [
      { model: "hybrid", points: [{ recall: 0, precision: 1 }, { recall: 1, precision: 0.2 }] },
      { model: "lightgbm", points: [{ recall: 0, precision: 0.8 }, { recall: 1, precision: 0.1 }] },
      { model: "rules", points: [{ recall: 0, precision: 1 }, { recall: 0.3, precision: 0.5 }] },
    ];
    expect(prCurveHeadline(curves, 0.04)).toBe(
      "At 50% recall, the claims Hybrid flags are fraud 60.0% of the time, against 45.0% for LightGBM; a flagger picking claims at random would be right 4.0% of the time. Rules baseline never reaches that recall.",
    );
  });

  it("says when no curve reaches the recall level", () => {
    expect(prCurveHeadline([{ model: "rules", points: [{ recall: 0, precision: 1 }, { recall: 0.2, precision: 0.5 }] }], 0.04)).toBe(
      "No model reaches 50% recall, so the curves cannot be compared there.",
    );
  });

  it("summarises calibration with the direction of the error", () => {
    const summary = present(calibrationSummary([
      { bin: 0, meanPredicted: 0.02, observedRate: 0.01, n: 900 },
      { bin: 1, meanPredicted: 0.4, observedRate: 0.3, n: 100 },
    ]));
    expect(calibrationHeadline(summary)).toBe(
      "Expected calibration error is 1.9 pp over 1,000 claims. The worst bin is off by 10.0 pp: predicted 40.0%, observed 30.0%. On average the model over-predicts risk.",
    );
  });

  it("states the peak saving and where the saving turns negative", () => {
    const summary = present(costSummary([
      { reviewPct: 0, netSavingGbp: 0, fraudValueCaughtShare: 0 },
      { reviewPct: 10, netSavingGbp: 123456, fraudValueCaughtShare: 0.62 },
      { reviewPct: 100, netSavingGbp: -5000, fraudValueCaughtShare: 1 },
    ]));
    expect(costHeadline(summary)).toBe(
      "Net saving peaks at £123,456 when the top 10% of claims are reviewed, catching 62.0% of fraud value. Past 100% reviewed the saving turns negative.",
    );
  });

  it("states the best and worst held-out pattern for a model", () => {
    const rows: ModelMetrics["holdout"] = [
      { typology: "early_claim", recall: { hybrid: 0.9 }, flaggedShare: 0.5 },
      { typology: "whiplash_tariff_gaming", recall: { hybrid: 0.2 }, flaggedShare: 0.1 },
    ];
    expect(holdoutHeadline(rows, "hybrid")).toBe(
      "Held out of training, Hybrid found 90.0% of early claim claims (its best case) and 20.0% of whiplash tariff gaming claims (its worst) across 2 patterns.",
    );
    expect(holdoutHeadline(rows, "rules")).toBe("No hold-out recall was reported.");
  });

  it("counts drift bands with the conventional cut points", () => {
    expect(
      driftHeadline([
        { feature: "claim_amount", psi: 0.31 },
        { feature: "policy_age_days", psi: 0.12 },
        { feature: "night_flag", psi: 0.02 },
      ]),
    ).toBe("1 of 3 features moved by 0.25 PSI or more and 1 more by 0.1 to 0.25. The largest shift is claim amount at 0.31.");
    expect(driftHeadline([{ feature: "a", psi: 0.01 }])).toBe("All 1 features stayed under 0.1 PSI. The largest shift is a at 0.01.");
  });

  it("compares conformal coverage with the target", () => {
    const base = { alpha: 0.1, flagShare: 0.05, clearShare: 0.85, uncertainShare: 0.1 };
    expect(conformalHeadline({ ...base, coverage: 0.912 })).toContain("meeting the target of at least 90.0%");
    expect(conformalHeadline({ ...base, coverage: 0.87 })).toContain("falling short of the target of at least 90.0%");
  });

  it("finds the widest parity gap", () => {
    const attributes = fairnessAttributes([
      { attribute: "region", group: "North", n: 100, flagRate: 0.1, fraudRate: 0.04 },
      { attribute: "region", group: "South", n: 300, flagRate: 0.06, fraudRate: 0.04 },
    ]);
    expect(fairnessHeadline(attributes)).toBe(
      'The widest flag-rate gap is +3.0 pp for region "North": 10.0% flagged against 7.0% across the attribute, where the fraud rates are 4.0% and 4.0%.',
    );
  });

  it("names the trap flagged furthest above its fraud rate and any that is missed", () => {
    const traps: ModelMetrics["traps"] = [
      { trap: "honest_but_odd", n: 100, flaggedShare: 0.3, fraudRate: 0, note: "" },
      { trap: "late_drift", n: 100, flaggedShare: 0.1, fraudRate: 0.2, note: "" },
    ];
    expect(trapHeadline(traps)).toBe(
      "Honest but odd is flagged furthest above its fraud rate: 30.0% of 100 claims flagged against 0.0% fraud. Late drift runs the other way: 10.0% flagged against 20.0% fraud, so fraud there is being missed.",
    );
  });

  it("totals the gain of the top three features over every feature", () => {
    const ranked = rankFeatures([
      { feature: "claim_amount", gain: 50 },
      { feature: "repairer_share", gain: 30 },
      { feature: "policy_age_days", gain: 10 },
      { feature: "night_flag", gain: 10 },
    ]);
    expect(importanceHeadline(ranked)).toBe(
      "Claim amount, repairer share and policy age days carry 90.0% of total gain across 4 features.",
    );
  });
});

describe("screening and retrieval headlines", () => {
  const benchmark = {
    positives: 2000,
    negatives: 4000,
    precision: 0.97,
    recall: 0.88,
    f1: 0.923,
    byPerturbation: [],
    baselineRapidfuzz: { precision: 0.9, recall: 0.8, f1: 0.847 },
    hardNegatives: { n: 500, falsePositiveRate: 0.02 },
  };

  // These two replace tests that compared the headline F1 with the baseline. The headline gives the
  // matcher a birth year and country the baseline never sees, so the pipeline's own benchmark notes
  // say to compare the name-only run with the baseline and never the headline.
  it("does not compare the headline F1 with the baseline when there is no name-only run", () => {
    const text = amlHeadline(benchmark);
    expect(text).toBe(
      "The matcher found 88.0% of 2,000 perturbed list names with 97.0% precision (headline F1 0.923, given the name plus birth year and country). That is more input than the rapidfuzz baseline gets (F1 0.847), so the two are not a like-for-like comparison.",
    );
    expect(text).not.toMatch(/ahead of|behind/);
  });

  it("compares the name-only run, which has the baseline's input, with the baseline", () => {
    const nameOnly = { precision: 0.9, recall: 0.85, f1: 0.89 };
    expect(amlHeadline({ ...benchmark, nameOnly })).toContain("On the name alone, which is all the baseline sees, it scores F1 0.890, 4.3 pp ahead of the rapidfuzz baseline at F1 0.847.");
    expect(amlHeadline({ ...benchmark, nameOnly: { ...nameOnly, f1: 0.8 } })).toContain("4.7 pp behind the rapidfuzz baseline");
    expect(amlHeadline({ ...benchmark, nameOnly: { ...nameOnly, f1: 0.847 } })).toContain("level with the rapidfuzz baseline");
  });

  it("reports retrieval at rank one and rank five", () => {
    expect(lawHeadline({ questions: 120, recallAt1: 0.55, recallAt3: 0.7, recallAt5: 0.8, mrr: 0.64, byKind: [] })).toBe(
      "The right provision was ranked first for 55.0% of 120 questions and in the top five for 80.0%. Mean reciprocal rank is 0.640.",
    );
  });

  it("names the weakest and strongest perturbation", () => {
    expect(
      perturbationHeadline([
        { type: "typo", n: 150, recall: 0.94 },
        { type: "transliteration", n: 150, recall: 0.9133 },
        { type: "alias", n: 150, recall: 1 },
      ]),
    ).toBe("Recall is lowest for transliteration at 91.3% over 150 names and highest for alias at 100.0%.");
  });

  it("does not invent a spread when every perturbation scores the same", () => {
    expect(perturbationHeadline([{ type: "typo", n: 10, recall: 1 }, { type: "alias", n: 10, recall: 1 }])).toBe(
      "Recall is 100.0% for every perturbation type.",
    );
  });

  it("names the weakest and strongest question kind", () => {
    expect(
      lawKindHeadline([
        { kind: "paraphrase", n: 50, recallAt5: 0.66 },
        { kind: "scenario", n: 30, recallAt5: 0.7 },
      ]),
    ).toBe("Recall at five is lowest for paraphrase questions at 66.0% over 50 questions and highest for scenario questions at 70.0%.");
  });
});
