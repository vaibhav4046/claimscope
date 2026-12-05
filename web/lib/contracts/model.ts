import { z } from "zod";
import { Band, ConformalLabel, IsoDateTime, Unit } from "./common";

export const FeatureSpec = z.object({
  name: z.string(),
  description: z.string(),
  kind: z.enum(["numeric", "binary", "count", "ratio"]),
});
export type FeatureSpec = z.infer<typeof FeatureSpec>;

/**
 * Flattened gradient-boosted tree. Traversal: start at internal node 0; go left when
 * x[splitFeature[i]] <= threshold[i], otherwise right. A child value >= 0 is an internal node
 * index. A child value < 0 is a leaf, with leaf index ~child (that is, -child - 1).
 * All features are finite numbers (no NaN), so no missing-value routing is needed.
 */
export const Tree = z.object({
  splitFeature: z.array(z.number().int()),
  threshold: z.array(z.number()),
  leftChild: z.array(z.number().int()),
  rightChild: z.array(z.number().int()),
  /** Mean raw output of the training rows reaching each internal node (for path attribution). */
  internalValue: z.array(z.number()),
  leafValue: z.array(z.number()),
});
export type Tree = z.infer<typeof Tree>;

export const Contribution = z.object({
  feature: z.string(),
  value: z.number(),
  /** Change in raw (log-odds) score attributed to this feature along the decision paths. */
  contribution: z.number(),
});
export type Contribution = z.infer<typeof Contribution>;

export const ModelBundle = z.object({
  version: z.string(),
  trainedAt: IsoDateTime,
  features: z.array(FeatureSpec).min(1),
  trees: z.array(Tree).min(1),
  /** Sum over trees of the root internalValue. contributions sum + bias = raw score. */
  bias: z.number(),
  /** Piecewise-linear isotonic map from sigmoid(raw) to calibrated probability. x ascending. */
  calibration: z.object({ x: z.array(Unit).min(2), y: z.array(Unit).min(2) }),
  /** Calibrated-probability cut points for bands. */
  bands: z.object({ medium: Unit, high: Unit, critical: Unit }),
  /**
   * Split conformal prediction on the calibrated probability p. Let qhat be the (1 - alpha)
   * quantile of nonconformity (1 - p of the true class) on the held-out calibration split.
   * includesFraud = (1 - p) <= qhat; includesHonest = p <= qhat.
   * flag if only fraud is included, clear if only honest, otherwise uncertain.
   */
  conformal: z.object({ alpha: Unit, qhat: Unit }),
});
export type ModelBundle = z.infer<typeof ModelBundle>;

export const ScoreResult = z.object({
  raw: z.number(),
  probability: Unit,
  band: Band,
  conformal: ConformalLabel,
  /** Sorted by absolute contribution, descending. */
  contributions: z.array(Contribution),
});
export type ScoreResult = z.infer<typeof ScoreResult>;
