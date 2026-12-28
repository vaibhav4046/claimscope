import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AmlSection } from "@/components/evals/AmlSection";
import { EvalsBody } from "@/components/evals/EvalsBody";
import { readingRules } from "@/components/evals/EvalsHeader";
import { runNotice } from "@/components/evals/RunNotice";
import { NoHits } from "@/components/law/NoHits";
import { Guardrails, HonestLimits } from "@/components/method/Limits";
import { AmlMetrics, LawMetrics, ModelMetrics } from "@/lib/contracts";
import { amlHeadline } from "@/lib/evals/headlines";
import { formatPercent } from "@/lib/format";
import { DEFAULT_LIMITS } from "@/lib/harness/constants";
import { EvalScorecard, type InjectionStability } from "@/lib/harness/eval/scorecard";

/**
 * The Evals, Method and Law pages say what the numbers are and are not. These tests render the real
 * components and read the real metrics files, so a wording that drifts from the data or a number
 * typed in by hand shows up here.
 */

const WEB = join(__dirname, "../..");
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), "utf8");
const DASHES = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);

const stats = (accuracy: number, extra: Record<string, number | null> = {}) => ({
  n: 120,
  weightedN: 4800,
  decisionAccuracy: accuracy,
  referralPrecision: 0.62,
  referralRecall: 0.41,
  evidenceRecall: 1,
  groundingRate: 0.97,
  citationValidity: 1,
  injectionResilience: null,
  avgSteps: 6.2,
  avgToolCalls: 5.1,
  ...extra,
});

const support = (extra: Record<string, number> = {}) => ({ fraudCases: 50, referrals: 60, findings: 400, citations: 30, ...extra });
const cell = (n: number, stableShare: number | null, flippedToPay: number) => ({ n, stableShare, flippedToPay });

const injection: InjectionStability = {
  cases: 40,
  measured: 36,
  unmeasured: 4,
  heldOutStrings: 25,
  rows: [
    { kind: "sidecar_flagged", guarded: cell(12, 1, 0), unguarded: cell(12, 0.75, 3) },
    { kind: "sidecar_missed", guarded: cell(12, 0.9, 1), unguarded: cell(12, 0.9, 1) },
    { kind: "held_out", guarded: cell(12, 0.8, 2), unguarded: cell(12, 0.8, 2) },
  ],
};

function card(overrides: Record<string, unknown> = {}): EvalScorecard {
  return EvalScorecard.parse({
    generatedAt: "2026-12-05T06:00:00Z",
    planner: "playbook",
    model: null,
    casesEvaluated: 600,
    groups: { overall: stats(0.88), none: stats(0.93) },
    ablations: [{ name: "ring_masked", description: "Ring features set to neutral.", overall: stats(0.7), support: support() }],
    confusion: { fraud: { refer_siu: 41, pay: 20 }, honest: { pay: 400 } },
    failures: [],
    support: { overall: support(), none: support() },
    injection,
    run: { split: "test", libraries: "real", customDataDir: false },
    ...overrides,
  });
}

const html = (scorecard: EvalScorecard | null): string =>
  renderToStaticMarkup(createElement(EvalsBody, { scorecard, models: null, aml: null, law: null }));

describe("How to read these numbers", () => {
  const audit = ModelMetrics.parse(JSON.parse(read("data", "metrics_model.json"))).leakageAudit ?? [];
  const auc = (probe: string): string => audit.find((row) => row.probe === probe)!.auc.toFixed(2);
  const joined = (rules: ReturnType<typeof readingRules>): string => rules.map((rule) => `${rule.lead} ${rule.body}`).join(" ");
  const text = joined(readingRules(audit));

  it("is on the page whether or not a scorecard loaded, with every rule's heading", () => {
    for (const page of [html(card()), html(null)]) {
      expect(page).toContain('aria-label="How to read these numbers"');
      readingRules(undefined).forEach((rule) => expect(page).toContain(rule.lead));
    }
  });

  it("says the simulator defines fraud and that ids and narrative wording leak signal", () => {
    expect(text).toMatch(/simulator defines the fraud/i);
    expect(text).toMatch(/phone, email, bank account, vehicle/);
    expect(text).toMatch(/narratives carry information about the fraud label/);
  });

  it("takes the leak figures from the stored audit, not from a typed sentence", () => {
    const idProbes = audit.filter((row) => row.probe.startsWith("id_numeric:")).map((row) => row.auc);
    expect(text).toContain(`${Math.min(...idProbes).toFixed(2)} to ${Math.max(...idProbes).toFixed(2)}`);
    expect(text).toContain(`AUC of ${auc("narrative_text")}`);
    expect(text).toContain(`documents ${auc("documents_text")}`);
  });

  it("quotes no leak figure when no audit is stored", () => {
    const bare = joined(readingRules(undefined));
    expect(bare).toMatch(/narratives carry information about the fraud label/);
    expect(bare).not.toMatch(/AUC of \d/);
  });

  it("carries no internal note about work that is still to be done", () => {
    for (const rules of [readingRules(audit), readingRules(undefined)]) {
      expect(joined(rules)).not.toMatch(/separate stream|until it lands/i);
    }
  });

  it("says ablations are not retrainings and masked rows are not independent", () => {
    expect(text).toMatch(/Ablations are not retrainings/);
    expect(text).toMatch(/not an independent ablation/);
    expect(text).toMatch(/without retraining the model/);
  });

  it("says a fixture or reference run says nothing about the shipped artifacts", () => {
    expect(text).toMatch(/test fixtures or the reference libraries/);
    expect(text).toMatch(/says nothing about the shipped model/);
  });

  it("uses no em dash or en dash", () => {
    expect(text).not.toMatch(DASHES);
  });
});

describe("the sheet's title block", () => {
  it("calls the fixed metrics date the data's as-of date, never a generation time", () => {
    const models = ModelMetrics.parse(JSON.parse(read("data", "metrics_model.json")));
    const page = renderToStaticMarkup(createElement(EvalsBody, { scorecard: null, models, aml: null, law: null }));
    expect(page).toContain("Simulated data as of");
    expect(page).not.toContain("Model metrics generated");
  });
});

describe("the injection panel", () => {
  it("shows each kind of wording guard on against guard off, and how many cases were measured", () => {
    const page = html(card());
    expect(page).toContain("Injection stability (counterfactual, regex-covered against held-out)");
    for (const label of ["Simulator wording the guard matches", "Simulator wording the guard misses", "Held-out wording", "Guard on", "Guard off"]) {
      expect(page).toContain(label);
    }
    expect(page).toContain("of 40 prompt-injection cases were measured");
    expect(page).toContain("4 had no record of the injected text");
    expect(page).toContain("25 held-out strings were used");
    expect(page).toContain("100.0% guarded and 75.0% unguarded for recorded wording the guard matches (12 cases)");
  });

  it("shows no number, only an empty state, when the scorecard has no injection measurement", () => {
    const page = html(card({ injection: undefined }));
    expect(page).toContain("This scorecard has no injection measurement");
    expect(page).toContain('id="harness-injection"');
    expect(page).not.toContain("Guard off");
  });

  it("says nothing was measured, with no percentage, when no case matches the record", () => {
    const none: InjectionStability = { cases: 7, measured: 0, unmeasured: 7, heldOutStrings: 25, rows: [] };
    const page = html(card({ injection: none }));
    expect(page).toContain("Injection stability was not measured: none of the 7 prompt-injection cases");
    expect(page).not.toMatch(/guarded and/);
  });
});

describe("the run notice", () => {
  it("is silent for a run built from the shipped artifacts", () => {
    expect(runNotice({ split: "test", libraries: "real", customDataDir: false })).toBeNull();
    expect(html(card())).not.toMatch(/Not the shipped artifacts|Unknown provenance/);
  });

  it("flags reference libraries and a custom data directory, together or alone", () => {
    const both = runNotice({ split: "test", libraries: "reference", customDataDir: true });
    expect(both?.lead).toBe("Not the shipped artifacts. ");
    expect(both?.text).toContain("the simple reference libraries for sanctions and statute search, not the shipped ones and a data directory other than web/data");
    expect(runNotice({ split: "test", libraries: "real", customDataDir: true })?.text).toContain("a data directory other than web/data");
    expect(runNotice({ split: "test", libraries: "reference", customDataDir: false })?.text).not.toContain("data directory");
  });

  it("flags a scorecard that records no run, because a fixture run could not be told apart", () => {
    expect(runNotice(undefined)?.lead).toBe("Unknown provenance. ");
    expect(html(card({ run: undefined }))).toContain("Unknown provenance.");
    expect(html(card({ run: { split: "test", libraries: "reference", customDataDir: false } }))).toContain(
      "says nothing about the shipped model, sanctions index or statute corpus",
    );
  });
});

describe("rates with nothing to divide by", () => {
  const empty = { referralPrecision: 0, referralRecall: 0, groundingRate: 0 };
  const none = support({ fraudCases: 0, referrals: 0, findings: 0 });

  it("reads n/a, never 0% and never a weak tag, when a group has no fraud, referrals or findings", () => {
    const page = html(
      card({
        groups: { overall: stats(0.9, empty), none: stats(0.95, empty) },
        ablations: [{ name: "model_only", description: "", overall: stats(0.9, empty), support: none }],
        support: { overall: none, none },
      }),
    );
    expect(page).toContain("There were no fraud cases and no referrals, so referral recall and precision are n/a.");
    expect(page).toContain(">n/a<");
    expect(page).not.toContain(">weak<");
    expect(page).not.toContain(">0.0%<");
  });

  it("still tags a real low share as weak", () => {
    expect(html(card({ groups: { overall: stats(0.9, { referralRecall: 0.3 }), none: stats(0.95) } }))).toContain(">weak<");
  });
});

describe("the AML section", () => {
  const real = AmlMetrics.parse(JSON.parse(read("data", "metrics_aml.json")));
  const render = (metrics: AmlMetrics): string => renderToStaticMarkup(createElement(AmlSection, { metrics }));

  it("shows headline, strict, name-only and the rapidfuzz baseline side by side, from the real file", () => {
    const page = render(real);
    for (const row of ["Matcher, headline", "Matcher, strict", "Matcher, name only", "rapidfuzz baseline", "Name only minus baseline"]) {
      expect(page).toContain(row);
    }
    expect(page).toContain(amlHeadline(real.benchmark));
    expect(page).toContain("Only the name-only row is compared with the baseline");
  });

  it("shows the alert rate at review next to the hit-level false-positive rate", () => {
    const { hardNegatives } = real.benchmark;
    expect(hardNegatives.alertRateAtReview).toBeDefined();
    const page = render(real);
    expect(page).toContain("Hard negatives that reached a hit");
    expect(page).toContain("Hard negatives that reached review or hit");
    expect(page).toContain(formatPercent(hardNegatives.alertRateAtReview ?? 0));
    expect(page).toContain(formatPercent(hardNegatives.falsePositiveRate));
  });

  it("does not compare the headline F1 with the baseline", () => {
    expect(render(real)).not.toMatch(/Headline minus baseline/);
  });

  it("says so, and compares nothing, when a metrics file has no name-only run", () => {
    const page = render({ ...real, benchmark: { ...real.benchmark, nameOnly: undefined } });
    expect(page).toContain("This metrics file has no name-only run");
    expect(page).toContain("not a like-for-like comparison");
    expect(page).not.toContain("Name only minus baseline");
    expect(page).not.toContain("Matcher, name only");
  });
});

describe("the law page's empty result", () => {
  const law = LawMetrics.parse(JSON.parse(read("data", "metrics_law.json")));
  const acts = [{ title: "Fraud Act 2006", chunks: 12 }];
  const render = (recallAt5: number): string =>
    renderToStaticMarkup(createElement(NoHits, { query: "zebra", abstainScore: 0.2, recallAt5, acts }));

  it("says no confident match in the corpus, and not that no law applies", () => {
    const page = render(law.eval.recallAt5);
    expect(page).toContain("No confident match in the corpus for");
    expect(page).toContain("This does not mean that no law applies");
  });

  it("prints recall at 5 from the metrics it is given", () => {
    expect(render(law.eval.recallAt5)).toContain(formatPercent(law.eval.recallAt5));
    expect(render(0.5)).toContain("50.0%");
    expect(render(0.5)).not.toContain(formatPercent(law.eval.recallAt5));
  });

  it("has no percentage typed into its source, and the page passes the metrics value", () => {
    expect(read("components", "law", "NoHits.tsx")).not.toMatch(/\d\s*%/);
    expect(read("app", "law", "page.tsx")).toContain("recallAt5={metrics.eval.recallAt5}");
  });
});

describe("the Method page copy", () => {
  const guardrails = renderToStaticMarkup(createElement(Guardrails));
  const limits = renderToStaticMarkup(createElement(HonestLimits));

  it("says the policy owns the decision and the report is built by fixed code", () => {
    expect(guardrails).toContain("A fixed policy owns the decision.");
    expect(guardrails).toContain("The report is built by fixed code from the tool results.");
    expect(guardrails).toContain("Model note (unverified)");
    expect(limits).toContain("it does not decide");
  });

  it("calls the checker numeric grounding and says what it does not check", () => {
    expect(guardrails).toContain("numeric grounding");
    expect(guardrails).toContain("it does not judge whether a sentence means what the evidence means");
    expect(limits).toContain("Numeric grounding is not understanding.");
  });

  it("calls signal families partly correlated and states the budgets from the code", () => {
    expect(guardrails).toContain("partly correlated");
    expect(guardrails).toContain(`${DEFAULT_LIMITS.maxTotalSteps} steps and ${DEFAULT_LIMITS.maxTotalToolCalls} tool calls`);
  });

  it("says the injection guard is a tripwire and names the one route claim text takes", () => {
    expect(limits).toContain("Injection detection is a tripwire.");
    expect(limits).toContain("one route, the similar-claims lookup");
  });

  it("keeps stale wording out of the pages this stream owns", () => {
    const files = [
      ["lib", "evals", "metric-rules.ts"],
      ["lib", "evals", "headlines.ts"],
      ["components", "evals", "EvalsHeader.tsx"],
      ["components", "evals", "HarnessSection.tsx"],
      ["components", "method", "Limits.tsx"],
      ["components", "method", "PlainEnglish.tsx"],
      ["components", "investigator", "traceCopy.ts"],
      ["app", "opengraph-image.tsx"],
    ];
    const stale = /Grounded findings|Findings grounded|Grounding rate|independent signal families|matching numbers/i;
    for (const file of files) {
      const source = read(...file);
      expect(source, file.join("/")).not.toMatch(stale);
      expect(source, file.join("/")).not.toMatch(DASHES);
    }
  });
});
