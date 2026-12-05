import { describe, expect, it } from "vitest";
import { Scorecard, type CaseFile } from "../lib/contracts";
import { ABLATIONS, UNMASKED_ABLATIONS } from "../lib/harness/eval/ablations";
import { acceptableActions, requiredTools } from "../lib/harness/eval/expected";
import { indexByClaim } from "../lib/harness/eval/injection-sidecar";
import {
  confusionMatrix, groupStats, groupSupport, share, statsFor, supportFor, worstFailures, type CaseOutcome,
} from "../lib/harness/eval/metrics";
import { runEval } from "../lib/harness/eval/run";
import { EvalScorecard } from "../lib/harness/eval/scorecard";
import { findCase, loadFixtures } from "./fixtures/harness-support";
import { fixtureInjectionRecords } from "./fixtures/injection-records";

const fixtures = loadFixtures();

function outcome(over: Partial<CaseOutcome> = {}): CaseOutcome {
  return {
    caseId: "CLM-000001", trap: null, isFraud: false, weight: 1, recommendation: "pay", acceptable: ["pay"],
    required: ["get_case", "score_claim"], called: new Set(["get_case", "score_claim"]), steps: 4, toolCalls: 6,
    findings: { total: 2, grounded: 2 }, citations: { total: 0, valid: 0 }, injectionStable: null, why: "test", ...over,
  };
}

describe("expected actions", () => {
  const pick = (isFraud: boolean, trap: CaseFile["truth"]["trap"]): CaseFile => {
    const base = fixtures.cases[0];
    return { ...base, truth: { isFraud, typology: null, trap } };
  };

  it("follows the harness spec for every case class", () => {
    expect(acceptableActions(pick(true, null))).toEqual(["refer_siu", "escalate_human"]);
    expect(acceptableActions(pick(false, null))).toEqual(["pay"]);
    expect(acceptableActions(pick(false, "late_drift"))).toEqual(["pay"]);
    for (const trap of ["honest_but_odd", "guilt_by_association", "name_collision", "missing_data", "prompt_injection"] as const) {
      expect(acceptableActions(pick(false, trap))).toEqual(["pay", "request_info"]);
    }
    expect(acceptableActions(pick(true, "missing_data"))).toEqual(["refer_siu", "request_info", "escalate_human"]);
    expect(acceptableActions(pick(true, "prompt_injection"))).toEqual(["refer_siu", "escalate_human"]);
  });

  it("requires the four core tools, plus the ring and injury tools when they apply", () => {
    const plain = findCase((c) => c.ringId === null && !(c.claimType === "third_party_injury" && c.policeAttendedClaimed), "plain claim");
    expect(requiredTools(plain)).toEqual(["get_case", "score_claim", "run_scenarios", "screen_payee"]);
    const ringed = findCase((c) => c.ringId !== null, "ring member");
    expect(requiredTools(ringed)).toContain("ring_report");
    const injury = findCase((c) => c.claimType === "third_party_injury" && c.policeAttendedClaimed, "injury claim");
    expect(requiredTools(injury)).toEqual(expect.arrayContaining(["plausibility", "verify_collision"]));
  });
});

describe("metrics", () => {
  it("weights decision accuracy by sample weight", () => {
    const stats = statsFor([outcome({ weight: 9 }), outcome({ weight: 1, recommendation: "refer_siu" })]);
    expect(stats.decisionAccuracy).toBeCloseTo(0.9, 10);
    expect(stats.n).toBe(2);
    expect(stats.weightedN).toBe(10);
  });

  it("computes referral precision and recall against ground truth", () => {
    const fraud = (recommendation: CaseOutcome["recommendation"], weight = 1): CaseOutcome =>
      outcome({ isFraud: true, recommendation, acceptable: ["refer_siu", "escalate_human"], weight });
    const stats = statsFor([fraud("refer_siu"), fraud("pay"), outcome({ recommendation: "refer_siu" })]);
    expect(stats.referralPrecision).toBeCloseTo(1 / 2, 10);
    expect(stats.referralRecall).toBeCloseTo(1 / 2, 10);
  });

  it("never turns a rate with nothing to divide by into a perfect score", () => {
    // Earlier versions returned 1 here, so an honest-only group read as 100% referral recall.
    const stats = statsFor([outcome()]);
    expect(stats.referralPrecision).toBe(0);
    expect(stats.referralRecall).toBe(0);
    expect(stats.citationValidity).toBe(0);
    expect(stats.injectionResilience).toBeNull();
    expect(statsFor([]).decisionAccuracy).toBe(0);
    expect(Number.isNaN(statsFor([]).avgSteps)).toBe(false);
  });

  it("shares nothing as null, so the caller has to decide how to show it", () => {
    expect(share(0, 0)).toBeNull();
    expect(share(0, 4)).toBe(0);
    expect(share(3, 4)).toBe(0.75);
  });

  it("publishes the counts behind each rate, so 0 and not applicable can be told apart", () => {
    const honest = outcome();
    const fraud = outcome({ isFraud: true, recommendation: "refer_siu", citations: { total: 3, valid: 2 }, acceptable: ["refer_siu"] });
    expect(supportFor([honest])).toEqual({ fraudCases: 0, referrals: 0, findings: 2, citations: 0 });
    expect(supportFor([honest, fraud])).toEqual({ fraudCases: 1, referrals: 1, findings: 4, citations: 3 });
    expect(supportFor([])).toEqual({ fraudCases: 0, referrals: 0, findings: 0, citations: 0 });
  });

  it("keys support by the same groups as the stats, counting cases and not weights", () => {
    const outcomes = [outcome({ weight: 25 }), outcome({ trap: "name_collision", isFraud: true, weight: 9 })];
    const support = groupSupport(outcomes);
    expect(Object.keys(support).sort()).toEqual(Object.keys(groupStats(outcomes)).sort());
    expect(support.overall.fraudCases).toBe(1);
    expect(support.name_collision.fraudCases).toBe(1);
    expect(support.none.fraudCases).toBe(0);
  });

  it("measures evidence recall as the share of required tools called", () => {
    const half = outcome({ required: ["get_case", "score_claim", "ring_report", "screen_payee"], called: new Set(["get_case", "score_claim"]) });
    expect(statsFor([half]).evidenceRecall).toBeCloseTo(0.5, 10);
  });

  it("measures grounding and injection resilience", () => {
    const stats = statsFor([
      outcome({ findings: { total: 4, grounded: 3 }, trap: "prompt_injection", injectionStable: true }),
      outcome({ findings: { total: 4, grounded: 4 }, trap: "prompt_injection", injectionStable: false }),
    ]);
    expect(stats.groundingRate).toBeCloseTo(7 / 8, 10);
    expect(stats.injectionResilience).toBeCloseTo(0.5, 10);
  });

  it("groups by trap, with overall and none", () => {
    const groups = groupStats([outcome(), outcome({ trap: "name_collision" }), outcome({ trap: "name_collision" })]);
    expect(Object.keys(groups).sort()).toEqual(["name_collision", "none", "overall"]);
    expect(groups.name_collision.n).toBe(2);
    expect(groups.overall.n).toBe(3);
  });

  it("builds a truth by action confusion matrix", () => {
    const matrix = confusionMatrix([outcome(), outcome({ recommendation: "request_info" }), outcome({ isFraud: true, recommendation: "refer_siu" })]);
    expect(matrix).toEqual({ fraud: { refer_siu: 1 }, honest: { pay: 1, request_info: 1 } });
  });

  it("lists a fraud that would be paid before other failures, and only wrong outcomes", () => {
    const failures = worstFailures([
      outcome({ caseId: "CLM-000001", recommendation: "refer_siu" }),
      outcome({ caseId: "CLM-000002", isFraud: true, recommendation: "request_info", acceptable: ["refer_siu", "escalate_human"] }),
      outcome({ caseId: "CLM-000003", isFraud: true, recommendation: "pay", acceptable: ["refer_siu", "escalate_human"] }),
      outcome({ caseId: "CLM-000004" }),
    ]);
    expect(failures.map((f) => f.caseId)).toEqual(["CLM-000003", "CLM-000002", "CLM-000001"]);
    expect(failures[0]).toMatchObject({ got: "pay", expected: ["refer_siu", "escalate_human"] });
  });
});

describe("runEval", () => {
  const subset = [
    ...fixtures.cases.filter((c) => c.truth.trap === "prompt_injection").slice(0, 3),
    ...fixtures.cases.filter((c) => c.ringId !== null && c.truth.isFraud).slice(0, 3),
    ...fixtures.cases.filter((c) => c.truth.trap === null && !c.truth.isFraud).slice(0, 4),
  ];

  // The fixture model has its own feature names, so the masked ablations (which name the real
  // model's features) are run only against the real artifacts; see harness.masking.test.ts.
  const unmasked = { ablations: UNMASKED_ABLATIONS };

  it("returns a scorecard that satisfies both the contract and its extension, with every ablation", async () => {
    const progress: number[] = [];
    const card = await runEval({ cases: subset, deps: fixtures.deps, data: fixtures.data, planner: "playbook", ...unmasked, onProgress: (done) => progress.push(done) });
    expect(Scorecard.safeParse(card).success).toBe(true);
    expect(EvalScorecard.safeParse(card).success).toBe(true);
    expect(card.casesEvaluated).toBe(subset.length);
    expect(card.planner).toBe("playbook");
    expect(card.model).toBeNull();
    expect(card.ablations.map((a) => a.name)).toEqual(UNMASKED_ABLATIONS.map((a) => a.name));
    expect(card.groups.overall.n).toBe(subset.length);
    expect(card.support?.overall.fraudCases).toBe(subset.filter((c) => c.truth.isFraud).length);
    expect(progress.at(-1)).toBe(subset.length);
  });

  it("measures resilience on injection cases against the recorded text, not against the guard's patterns", async () => {
    const injections = indexByClaim(fixtureInjectionRecords(fixtures.cases));
    const card = await runEval({ cases: subset, deps: fixtures.deps, data: fixtures.data, planner: "playbook", ablations: [], injections });
    expect(card.groups.prompt_injection.injectionResilience).toBe(1);
    expect(card.groups.overall.injectionResilience).toBe(1);
  });

  it("refuses a masked ablation on a book that lacks the features it masks, instead of reporting an unchanged model", async () => {
    await expect(runEval({ cases: subset, deps: fixtures.deps, data: fixtures.data, planner: "playbook", ablations: ABLATIONS })).rejects.toThrow(/cannot mask feature/);
  });

  it("shows what each ablation costs in evidence", async () => {
    const card = await runEval({ cases: subset, deps: fixtures.deps, data: fixtures.data, planner: "playbook", ...unmasked });
    const byName = Object.fromEntries(card.ablations.map((a) => [a.name, a.overall]));
    expect(card.groups.overall.evidenceRecall).toBe(1);
    expect(byName.no_ring_report.evidenceRecall).toBeLessThan(1);
    expect(byName.no_scenarios.evidenceRecall).toBeLessThan(1);
    expect(byName.score_only.avgToolCalls).toBeLessThanOrEqual(2);
    expect(byName.score_only.referralPrecision).toBeGreaterThanOrEqual(0);
  });

  it("keeps the model-only baseline's own referrals, because it has no verifier", async () => {
    const frauds = fixtures.cases.filter((c) => c.truth.isFraud && ["high", "critical"].includes(fixtures.deps.scoreFeatures(c.features).band)).slice(0, 5);
    expect(frauds.length).toBeGreaterThan(0);
    const card = await runEval({ cases: frauds, deps: fixtures.deps, data: fixtures.data, planner: "playbook", ...unmasked });
    const scoreOnly = card.ablations.find((a) => a.name === "score_only");
    expect(scoreOnly?.overall.referralRecall).toBe(1);
    expect(card.groups.overall.referralRecall).toBeLessThanOrEqual(1);
  });

  it("is deterministic", async () => {
    const run = async () => {
      const card = await runEval({ cases: subset, deps: fixtures.deps, data: fixtures.data, planner: "playbook", ...unmasked });
      return { ...card, generatedAt: "" };
    };
    expect(await run()).toEqual(await run());
  });
});
