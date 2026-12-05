import { describe, expect, it } from "vitest";
import type { GroupStats } from "@/lib/contracts";
import type { GroupSupport } from "@/lib/harness/eval/scorecard";
import {
  HARNESS_MEASURES,
  ablationLabel,
  applicableShares,
  calibrationSummary,
  confusionRows,
  costSummary,
  deltaPoints,
  fairnessAttributes,
  formatDeltaPoints,
  groupLabel,
  intensityStep,
  isWeakShare,
  maxRecallAt,
  measureValue,
  orderGroupKeys,
  psiBand,
  rankFeatures,
  reviewBudgets,
  weakShareCount,
} from "./metric-rules";

describe("isWeakShare", () => {
  it("tags anything under one half", () => {
    expect(isWeakShare(0.4999)).toBe(true);
    expect(isWeakShare(0)).toBe(true);
  });

  it("does not tag one half or more", () => {
    expect(isWeakShare(0.5)).toBe(false);
    expect(isWeakShare(0.93)).toBe(false);
  });

  it("does not tag a measure that does not apply", () => {
    expect(isWeakShare(null)).toBe(false);
  });
});

describe("weakShareCount", () => {
  const stats: GroupStats = {
    n: 10,
    weightedN: 10,
    decisionAccuracy: 0.9,
    referralPrecision: 0.4,
    referralRecall: 0.3,
    evidenceRecall: 1,
    groundingRate: 1,
    citationValidity: 1,
    injectionResilience: null,
    avgSteps: 0.2,
    avgToolCalls: 0.1,
  };

  it("counts shares under 0.5 and ignores averages and a null share", () => {
    expect(weakShareCount(stats)).toBe(2);
  });

  it("does not count a rate with nothing to divide by, because its stored 0 is not a result", () => {
    const empty = { ...stats, referralPrecision: 0, referralRecall: 0 };
    const support: GroupSupport = { fraudCases: 0, referrals: 0, findings: 4, citations: 4 };
    expect(weakShareCount(empty)).toBe(2);
    expect(weakShareCount(empty, support)).toBe(0);
  });
});

describe("measureValue and applicableShares", () => {
  const stats: GroupStats = {
    n: 10,
    weightedN: 10,
    decisionAccuracy: 0.9,
    referralPrecision: 0,
    referralRecall: 0,
    evidenceRecall: 1,
    groundingRate: 0,
    citationValidity: 0,
    injectionResilience: 1,
    avgSteps: 4,
    avgToolCalls: 3,
  };
  const support: GroupSupport = { fraudCases: 0, referrals: 6, findings: 0, citations: 2 };

  it("returns null for each rate whose own denominator is zero", () => {
    expect(measureValue("referralRecall", stats, support)).toBeNull();
    expect(measureValue("groundingRate", stats, support)).toBeNull();
  });

  it("keeps a real 0 when its denominator is not zero", () => {
    expect(measureValue("referralPrecision", stats, support)).toBe(0);
    expect(measureValue("citationValidity", stats, support)).toBe(0);
  });

  it("keys each rate to its own count, not to the group size", () => {
    expect(measureValue("referralPrecision", stats, { ...support, referrals: 0 })).toBeNull();
    expect(measureValue("citationValidity", stats, { ...support, citations: 0 })).toBeNull();
    expect(measureValue("referralRecall", stats, { ...support, fraudCases: 1 })).toBe(0);
    expect(measureValue("groundingRate", stats, { ...support, findings: 3 })).toBe(0);
  });

  it("falls back to the group size when no support was written, and to n/a for an empty group", () => {
    expect(measureValue("referralRecall", stats)).toBe(0);
    expect(measureValue("decisionAccuracy", { ...stats, n: 0 }, support)).toBeNull();
  });

  it("lists only the shares that have something to divide by", () => {
    expect(applicableShares(stats, support)).toEqual([
      "decisionAccuracy",
      "referralPrecision",
      "evidenceRecall",
      "citationValidity",
      "injectionResilience",
    ]);
    expect(applicableShares({ ...stats, injectionResilience: null }, support)).not.toContain("injectionResilience");
  });
});

describe("ablationLabel", () => {
  it("humanises a tool ablation", () => {
    expect(ablationLabel("no_graph_tool")).toBe("No graph tool");
  });

  it("says a masked ablation is masked and not retrained", () => {
    expect(ablationLabel("ring_masked")).toBe("Ring (masked, not retrained)");
    expect(ablationLabel("scenario_masked")).toContain("not retrained");
  });
});

const DASHES = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);

describe("harness measure wording", () => {
  const byKey = (key: string) => HARNESS_MEASURES.find((measure) => measure.key === key);

  it("calls the grounding rate numeric grounding and says meaning is not checked", () => {
    expect(byKey("groundingRate")?.label).toBe("Numeric grounding");
    expect(byKey("groundingRate")?.meaning).toContain("Meaning is not checked");
  });

  it("labels injection stability as a counterfactual", () => {
    expect(byKey("injectionResilience")?.label).toBe("Injection stability (counterfactual)");
  });

  it("says when a referral rate is n/a", () => {
    expect(byKey("referralRecall")?.meaning).toContain("n/a when there were no fraud cases");
    expect(byKey("referralPrecision")?.meaning).toContain("n/a when there were no referrals");
  });

  it("never types an em dash or an en dash", () => {
    for (const measure of HARNESS_MEASURES) expect(measure.label + measure.meaning).not.toMatch(DASHES);
  });
});

describe("percentage point deltas", () => {
  it("measures the difference in points", () => {
    expect(deltaPoints(0.72, 0.9)).toBeCloseTo(-18, 10);
  });

  it("signs positive and negative deltas", () => {
    expect(formatDeltaPoints(3.24)).toBe("+3.2 pp");
    expect(formatDeltaPoints(-18)).toBe("-18.0 pp");
  });

  it("shows no sign when the delta rounds to zero", () => {
    expect(formatDeltaPoints(-0.04)).toBe("0.0 pp");
    expect(formatDeltaPoints(0)).toBe("0.0 pp");
  });
});

describe("cohort ordering", () => {
  it("puts overall, none, then traps in their fixed order, then unknown keys", () => {
    expect(orderGroupKeys(["name_collision", "zzz_new", "prompt_injection", "none", "overall", "late_drift"])).toEqual([
      "overall",
      "none",
      "prompt_injection",
      "name_collision",
      "late_drift",
      "zzz_new",
    ]);
  });

  it("labels the synthetic keys in plain words", () => {
    expect(groupLabel("overall")).toBe("All cases");
    expect(groupLabel("honest_but_odd")).toBe("Honest but odd");
  });
});

describe("confusionRows", () => {
  const matrix = { fraud: { refer_siu: 6, escalate_human: 2, pay: 2 }, honest: { pay: 9, request_info: 1 } };

  it("always has the four allowed actions as columns, in policy order", () => {
    expect(confusionRows(matrix).actions).toEqual(["pay", "request_info", "refer_siu", "escalate_human"]);
  });

  it("fills missing cells with zero and computes row shares", () => {
    const { rows } = confusionRows(matrix);
    const fraud = rows.find((row) => row.truth === "fraud");
    expect(fraud?.total).toBe(10);
    expect(fraud?.cells.map((cell) => cell.count)).toEqual([2, 0, 6, 2]);
    expect(fraud?.cells.map((cell) => cell.rowShare)).toEqual([0.2, 0, 0.6, 0.2]);
  });

  it("appends an action outside the policy list instead of dropping it", () => {
    const { actions, rows } = confusionRows({ fraud: { deny: 3, pay: 1 } });
    expect(actions[actions.length - 1]).toBe("deny");
    expect(rows[0].cells.find((cell) => cell.action === "deny")?.count).toBe(3);
  });

  it("gives an empty row a zero share rather than dividing by zero", () => {
    const { rows } = confusionRows({ honest: {} });
    expect(rows[0].cells.every((cell) => cell.rowShare === 0)).toBe(true);
  });
});

describe("intensityStep", () => {
  it.each([
    [0, 0],
    [0.04, 1],
    [0.1, 2],
    [0.249, 2],
    [0.25, 3],
    [0.499, 3],
    [0.5, 4],
    [1, 4],
  ])("maps a row share of %s to step %s", (share, step) => {
    expect(intensityStep(share)).toBe(step);
  });
});

describe("psiBand", () => {
  it("uses the conventional 0.1 and 0.25 cut points, inclusive at the lower edge", () => {
    expect(psiBand(0.099)).toBe("stable");
    expect(psiBand(0.1)).toBe("moderate");
    expect(psiBand(0.249)).toBe("moderate");
    expect(psiBand(0.25)).toBe("major");
  });
});

describe("fairnessAttributes", () => {
  const rows = [
    { attribute: "region", group: "North", n: 100, flagRate: 0.1, fraudRate: 0.04 },
    { attribute: "region", group: "South", n: 300, flagRate: 0.06, fraudRate: 0.04 },
    { attribute: "age_band", group: "18-24", n: 50, flagRate: 0.2, fraudRate: 0.08 },
  ];

  it("groups by attribute in first-seen order", () => {
    expect(fairnessAttributes(rows).map((item) => item.attribute)).toEqual(["region", "age_band"]);
  });

  it("weights the attribute's overall rate by group size", () => {
    const region = fairnessAttributes(rows)[0];
    expect(region.n).toBe(400);
    expect(region.flagRate).toBeCloseTo(0.07, 10);
  });

  it("measures each group against that overall rate in points", () => {
    const [north, south] = fairnessAttributes(rows)[0].rows;
    expect(north.flagGapPp).toBeCloseTo(3, 10);
    expect(south.flagGapPp).toBeCloseTo(-1, 10);
    expect(north.fraudGapPp).toBeCloseTo(0, 10);
  });

  it("has a zero gap for an attribute with one group", () => {
    expect(fairnessAttributes(rows)[1].rows[0].flagGapPp).toBeCloseTo(0, 10);
  });
});

describe("rankFeatures", () => {
  it("sorts by gain and shares the total over every feature", () => {
    const ranked = rankFeatures([
      { feature: "a", gain: 10 },
      { feature: "b", gain: 30 },
      { feature: "c", gain: 60 },
    ]);
    expect(ranked.map((item) => item.feature)).toEqual(["c", "b", "a"]);
    expect(ranked.map((item) => item.share)).toEqual([0.6, 0.3, 0.1]);
  });

  it("gives zero shares when there is no gain at all", () => {
    expect(rankFeatures([{ feature: "a", gain: 0 }])[0].share).toBe(0);
  });
});

describe("reviewBudgets and maxRecallAt", () => {
  it("lists each review budget once, ascending", () => {
    const point = (topPct: number) => ({ topPct, precision: 0, recall: 0, lift: 0 });
    const budgets = reviewBudgets([
      { name: "rules", prAuc: 0, rocAuc: 0, top: [point(5), point(1)] },
      { name: "hybrid", prAuc: 0, rocAuc: 0, top: [point(1), point(10), point(5)] },
    ]);
    expect(budgets).toEqual([1, 5, 10]);
  });

  it("caps recall by what the base rate allows", () => {
    expect(maxRecallAt(1, 0.04)).toBeCloseTo(0.25, 10);
    expect(maxRecallAt(10, 0.04)).toBe(1);
    expect(maxRecallAt(5, 0)).toBe(1);
  });
});

describe("calibrationSummary", () => {
  it("is null when no bin holds a claim", () => {
    expect(calibrationSummary([{ bin: 0, meanPredicted: 0.1, observedRate: 0.1, n: 0 }])).toBeNull();
  });

  it("weights the error by bin size and names the worst bin", () => {
    const summary = calibrationSummary([
      { bin: 0, meanPredicted: 0.02, observedRate: 0.01, n: 900 },
      { bin: 1, meanPredicted: 0.4, observedRate: 0.3, n: 100 },
    ]);
    expect(summary?.claims).toBe(1000);
    expect(summary?.ecePp).toBeCloseTo((900 * 0.01 + 100 * 0.1) / 1000 * 100, 8);
    expect(summary?.worst.bin).toBe(1);
    expect(summary?.worst.gapPp).toBeCloseTo(-10, 8);
  });

  it("reports over-prediction, under-prediction and balance", () => {
    const bins = (predicted: number, observed: number) => [{ bin: 0, meanPredicted: predicted, observedRate: observed, n: 10 }];
    expect(calibrationSummary(bins(0.2, 0.1))?.bias).toBe("over");
    expect(calibrationSummary(bins(0.1, 0.2))?.bias).toBe("under");
    expect(calibrationSummary(bins(0.1, 0.1))?.bias).toBe("balanced");
  });
});

describe("costSummary", () => {
  const point = (reviewPct: number, netSavingGbp: number, fraudValueCaughtShare = 0) => ({
    reviewPct,
    netSavingGbp,
    fraudValueCaughtShare,
  });

  it("finds the peak and the share where review stops paying back", () => {
    const summary = costSummary([point(40, -500), point(0, 0), point(10, 4000, 0.6), point(20, 2000), point(5, 3000)]);
    expect(summary?.peak.reviewPct).toBe(10);
    expect(summary?.lossFromPct).toBe(40);
    expect(summary?.neverPaysBack).toBe(false);
  });

  it("has no loss point when the saving stays positive", () => {
    expect(costSummary([point(0, 0), point(10, 100), point(20, 50)])?.lossFromPct).toBeNull();
  });

  it("says reviewing never pays back when nothing is above zero", () => {
    const summary = costSummary([point(0, 0), point(10, -20)]);
    expect(summary?.neverPaysBack).toBe(true);
  });

  it("is null for an empty curve", () => {
    expect(costSummary([])).toBeNull();
  });
});
