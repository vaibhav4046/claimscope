/**
 * A made-up eval gate report, so the browser tests render the desk's results table and the Evals
 * quality section. The values are round on purpose and measure nothing.
 */
import type { QualityReport } from "../../lib/quality/report";
import { FIXED_TIME } from "./rng";

const share = (value: number) => ({ value, low: value - 0.1, high: value + 0.1, n: 100 });
const latencyMs = { p50: 1, p95: 2 };

const decisions = (value: number) => ({
  accuracy: share(value),
  referralPrecision: share(value),
  referralRecall: share(value - 0.3),
  firmShare: share(value),
  firmAccuracy: share(value),
  honestReferred: share(0),
});

const retrieval = (value: number) => ({
  answerable: 80,
  outOfScope: 20,
  recallAt1: share(value - 0.2),
  recallAt5: share(value),
  mrr: share(value - 0.1),
  ndcgAt5: share(value - 0.1),
  rejectedOutOfScope: share(value),
  answeredAnswerable: share(value),
  latencyMs,
});

export function buildQuality(): QualityReport {
  const tune = { system: retrieval(0.7), baseline: retrieval(0.6) };
  return {
    generatedAt: FIXED_TIME,
    harness: { split: "test", cases: 100, system: decisions(0.8), baseline: decisions(0.9), latencyMs },
    retrieval: { tune, heldOut: tune },
    faithfulness: {
      reports: 100,
      verifierFalseAlarms: 0,
      baselineFalseAlarms: 0,
      rows: [{ mutation: "number_changed", reports: 100, verifierCaught: 100, baselineCaught: 100 }],
    },
    feedback: { cases: 0, satisfied: 0 },
  };
}
