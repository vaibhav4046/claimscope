/**
 * score_claim and run_scenarios.
 *
 * score_claim always scores the case's own feature vector through the model library, and scores a
 * second time when feature overrides are given, so a what-if is reported against its baseline.
 * run_scenarios returns the 13 fixed rule scenarios that were evaluated for the case.
 */
import { z } from "zod";
import { Band, ConformalLabel, Contribution, Scenario, Unit } from "../../contracts";
import { STRONG_SCENARIO_SEVERITY } from "../constants";
import { fmtNum, fmtPct, fmtProbability } from "../numfmt";
import { defineTool, NoInput, ToolError } from "./types";

const MAX_OVERRIDES = 8;
const TOP_CONTRIBUTIONS = 5;

export const ScoreInput = z.object({
  overrides: z
    .record(z.string(), z.number())
    .refine((o) => Object.keys(o).length <= MAX_OVERRIDES, `at most ${MAX_OVERRIDES} overrides`)
    .optional(),
});

export const ScoreOutput = z.object({
  /** True when feature overrides were applied. Only a claim that is not a what-if counts as its score. */
  whatIf: z.boolean(),
  probability: Unit,
  band: Band,
  conformal: ConformalLabel,
  raw: z.number(),
  baselineProbability: Unit,
  baselineBand: Band,
  delta: z.number(),
  overridesApplied: z.array(z.object({ feature: z.string(), from: z.number(), to: z.number() })),
  /** Percentile of the unsupervised anomaly score, 0 to 1. */
  anomalyPercentile: Unit,
  /** Calibrated probability times the amount claimed, in GBP. */
  expectedLoss: z.number(),
  topContributions: z.array(Contribution).max(TOP_CONTRIBUTIONS),
});
export type ScoreOutput = z.infer<typeof ScoreOutput>;

export const scoreClaimTool = defineTool({
  name: "score_claim",
  description:
    "Score the claim with the fraud model. Optional feature overrides run a what-if against the baseline.",
  input: ScoreInput,
  output: ScoreOutput,
  run({ overrides = {} }, { caseFile: c, deps }): ScoreOutput {
    const unknown = Object.keys(overrides).filter((name) => !Object.hasOwn(c.features, name));
    if (unknown.length > 0) {
      throw new ToolError(`unknown feature(s): ${unknown.join(", ")}; valid names: ${Object.keys(c.features).join(", ")}`);
    }
    const baseline = deps.scoreFeatures(c.features);
    const whatIf = Object.keys(overrides).length > 0;
    const scored = whatIf ? deps.scoreFeatures({ ...c.features, ...overrides }) : baseline;
    const top = [...scored.contributions]
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, TOP_CONTRIBUTIONS);
    return {
      whatIf,
      probability: scored.probability,
      band: scored.band,
      conformal: scored.conformal,
      raw: scored.raw,
      baselineProbability: baseline.probability,
      baselineBand: baseline.band,
      delta: scored.probability - baseline.probability,
      overridesApplied: Object.entries(overrides).map(([feature, to]) => ({ feature, from: c.features[feature], to })),
      anomalyPercentile: c.risk.anomaly,
      expectedLoss: scored.probability * c.amountClaimed,
      topContributions: top,
    };
  },
  summarise(o) {
    const lead = o.topContributions[0];
    const driver = lead === undefined ? "" : `; top driver ${lead.feature} (${lead.contribution >= 0 ? "+" : "-"}${fmtNum(Math.abs(lead.contribution))})`;
    const base = `fraud probability ${fmtProbability(o.probability)} (band ${o.band}, conformal ${o.conformal})${driver}`;
    return o.whatIf ? `what-if: ${base}, baseline ${fmtPct(o.baselineProbability)}` : base;
  },
});

export const ScenariosOutput = z.object({
  total: z.number().int(),
  firedCount: z.number().int(),
  /** Fired scenarios at or above the strong severity. */
  strongCount: z.number().int(),
  scenarios: z.array(Scenario),
});
export type ScenariosOutput = z.infer<typeof ScenariosOutput>;

export const runScenariosTool = defineTool({
  name: "run_scenarios",
  description: "Report which of the 13 fixed fraud scenarios fired for this claim, with the numbers behind each.",
  input: NoInput,
  output: ScenariosOutput,
  run(_input, { caseFile: c }): ScenariosOutput {
    const fired = c.scenarios.filter((s) => s.fired);
    return {
      total: c.scenarios.length,
      firedCount: fired.length,
      strongCount: fired.filter((s) => s.severity >= STRONG_SCENARIO_SEVERITY).length,
      scenarios: c.scenarios,
    };
  },
  summarise: (o) =>
    o.firedCount === 0
      ? `no scenario fired (0 of ${o.total})`
      : `${o.firedCount} of ${o.total} scenarios fired (${o.strongCount} strong): ${o.scenarios
          .filter((s) => s.fired)
          .map((s) => s.code)
          .join(", ")}`,
});
