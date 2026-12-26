/**
 * The record the eval gate writes (data/quality.json), the floors it must not fall below
 * (evals/floors.json), and the check itself. Pure: scripts/eval-gate.ts does the reading.
 */
import { z } from "zod";

const Estimate = z.object({ value: z.number(), low: z.number(), high: z.number(), n: z.number().int() });

export const Decisions = z.object({
  /** The recommendation is in the acceptable set for the case (eval/expected.ts). */
  accuracy: Estimate,
  referralPrecision: Estimate,
  referralRecall: Estimate,
  /** Share of claims given a firm answer (pay or refer) rather than passed on for more work. */
  firmShare: Estimate,
  firmAccuracy: Estimate,
  /** Share of honest claims sent to the special investigations unit. Lower is better. */
  honestReferred: Estimate,
});
export type Decisions = z.infer<typeof Decisions>;

const Latency = z.object({ p50: z.number(), p95: z.number() });

const Retrieval = z.object({
  answerable: z.number().int(),
  outOfScope: z.number().int(),
  recallAt1: Estimate,
  recallAt5: Estimate,
  mrr: Estimate,
  ndcgAt5: Estimate,
  rejectedOutOfScope: Estimate,
  answeredAnswerable: Estimate,
  latencyMs: Latency,
});

export const QualityReport = z.object({
  generatedAt: z.iso.datetime(),
  harness: z.object({ split: z.string(), cases: z.number().int(), system: Decisions, baseline: Decisions, latencyMs: Latency }),
  retrieval: z.object({
    tune: z.object({ system: Retrieval, baseline: Retrieval }),
    heldOut: z.object({ system: Retrieval, baseline: Retrieval }),
  }),
  faithfulness: z.object({
    reports: z.number().int(),
    verifierFalseAlarms: z.number().int(),
    baselineFalseAlarms: z.number().int(),
    rows: z.array(
      z.object({ mutation: z.string(), reports: z.number().int(), verifierCaught: z.number().int(), baselineCaught: z.number().int() }),
    ),
  }),
  feedback: z.object({ cases: z.number().int(), satisfied: z.number().int() }),
});
export type QualityReport = z.infer<typeof QualityReport>;

export const Floors = z.object({
  /** Dotted path into the report to the lowest value that passes. */
  min: z.record(z.string(), z.number()),
  /** Dotted path into the report to the highest value that passes. */
  max: z.record(z.string(), z.number()),
});
export type Floors = z.infer<typeof Floors>;

export function valueAt(report: unknown, path: string): number {
  let node = report;
  for (const key of path.split(".")) {
    if (node === null || typeof node !== "object" || !Object.hasOwn(node, key)) throw new Error(`no metric at ${path}`);
    node = (node as Record<string, unknown>)[key];
  }
  if (typeof node !== "number" || !Number.isFinite(node)) throw new Error(`metric ${path} is not a number`);
  return node;
}

/** One line per floor that is broken. A floor naming a metric that does not exist throws. */
export function brokenFloors(report: QualityReport, floors: Floors): string[] {
  const show = (x: number): string => Number(x.toFixed(4)).toString();
  const low = Object.entries(floors.min)
    .filter(([path, floor]) => valueAt(report, path) < floor)
    .map(([path, floor]) => `${path} is ${show(valueAt(report, path))}, below the floor ${show(floor)}`);
  const high = Object.entries(floors.max)
    .filter(([path, ceiling]) => valueAt(report, path) > ceiling)
    .map(([path, ceiling]) => `${path} is ${show(valueAt(report, path))}, above the ceiling ${show(ceiling)}`);
  return [...low, ...high];
}

/**
 * What the gate holds. Retrieval is gated on the tune split, so the held-out numbers stay a
 * measurement and are never the thing a change is shaped to pass.
 */
const GATED_MIN = [
  "harness.system.accuracy.value",
  "harness.system.referralPrecision.value",
  "harness.system.referralRecall.value",
  "harness.system.firmAccuracy.value",
  "retrieval.tune.system.recallAt5.value",
  "retrieval.tune.system.mrr.value",
  "retrieval.tune.system.ndcgAt5.value",
  "retrieval.tune.system.rejectedOutOfScope.value",
  "retrieval.tune.system.answeredAnswerable.value",
  "feedback.satisfied",
] as const;
const GATED_MAX = ["harness.system.honestReferred.value", "faithfulness.verifierFalseAlarms"] as const;

/** Slack for floating point, not for regressions: the system is deterministic. */
const SLACK = 0.001;

export function floorsFrom(report: QualityReport): Floors {
  const round = (x: number, up: boolean): number => (up ? Math.ceil(x * 1000) : Math.floor(x * 1000)) / 1000;
  const min: Record<string, number> = Object.fromEntries(
    GATED_MIN.map((path) => [path, path === "feedback.satisfied" ? valueAt(report, path) : round(valueAt(report, path) - SLACK, false)]),
  );
  report.faithfulness.rows.forEach((row, index) => {
    min[`faithfulness.rows.${index}.verifierCaught`] = row.verifierCaught;
  });
  const max = Object.fromEntries(
    GATED_MAX.map((path) => [path, path.startsWith("faithfulness") ? valueAt(report, path) : round(valueAt(report, path) + SLACK, true)]),
  );
  return { min, max };
}
