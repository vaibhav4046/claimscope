/**
 * A hand-built gradient-boosted-tree bundle. The trees are written by hand as nested splits,
 * then flattened into the contract layout. Internal node values are the row-count-weighted mean
 * of the children over the train split, so Saabas attribution sums exactly to the raw score.
 * Leaf values are log-odds. The trees are tuned so most fraud scores above most honest claims
 * but with deliberate overlap (some honest-but-odd claims score high, some fraud stays medium).
 */
import type { ModelBundle, Tree } from "../../lib/contracts";
import { FEATURE_SPECS } from "./features";
import { FIXED_TIME, round } from "./rng";
import type { Features } from "./types";

interface Split {
  readonly f: string;
  readonly t: number;
  readonly l: Node;
  readonly r: Node;
}
type Node = number | Split;

const split = (f: string, t: number, l: Node, r: Node): Split => ({ f, t, l, r });

const TREE_SPECS: readonly Split[] = [
  split("amount_ratio", 1.35, -0.6, split("amount_ratio", 1.8, 0.3, split("amount_ratio", 2.4, 1.2, 1.5))),
  split("policy_age_days", 30, split("amount_k", 3.0, 0.3, 1.25), split("policy_age_days", 120, 0.0, -0.4)),
  split("injured_per_occupant", 1.0, split("injured_count", 3.5, -0.5, 1.7), split("injured_per_occupant", 1.6, 0.9, 1.6)),
  split("collision_missing", 0.5, split("police_claimed", 0.5, -0.3, -0.2), 1.8),
  split("phone_shared_count", 0.5, split("bank_shared_count", 0.5, -0.3, 1.2), split("bank_shared_count", 0.5, 1.0, 1.8)),
  split("narrative_max_cosine", 0.5, -0.3, split("narrative_max_cosine", 0.65, 0.1, split("narrative_max_cosine", 0.85, 0.4, 0.6))),
  split("identity_reuse_count", 0.5, -0.1, 0.8),
  split("repairer_share_180d", 0.1, split("solicitor_share_180d", 0.1, -0.2, 0.6), 0.7),
  split("tariff_edge", 0.5, split("low_speed_junction", 0.5, -0.2, split("is_injury", 0.5, -0.2, 0.4)), 1.1),
  split("prior_claims_24m", 1.5, split("missing_fields", 0.5, -0.1, split("missing_fields", 1.5, 0.5, 1.1)), 0.6),
  split("report_delay_days", 10, split("report_delay_days", 3, -0.15, 0.0), split("report_delay_days", 30, 0.3, 0.7)),
  split("amount_k", 1.0, -0.2, split("amount_k", 3.0, 0.0, split("amount_k", 6.0, 0.2, 0.3))),
];

/** Hand-chosen monotone map from sigmoid(raw) to calibrated probability (fixture only). */
const CALIBRATION = {
  x: [0, 0.02, 0.05, 0.1, 0.2, 0.35, 0.5, 0.7, 1],
  y: [0, 0.01, 0.04, 0.09, 0.2, 0.4, 0.58, 0.78, 1],
};
const BANDS = { medium: 0.1, high: 0.4, critical: 0.7 };
const ALPHA = 0.1;

function flatten(spec: Split, rows: readonly Features[], featureIndex: ReadonlyMap<string, number>): Tree {
  const tree = {
    splitFeature: [] as number[], threshold: [] as number[], leftChild: [] as number[],
    rightChild: [] as number[], internalValue: [] as number[], leafValue: [] as number[],
  };
  const visit = (node: Node, reaching: readonly Features[]): { ref: number; value: number } => {
    if (typeof node === "number") {
      tree.leafValue.push(node);
      return { ref: ~(tree.leafValue.length - 1), value: node };
    }
    const i = tree.splitFeature.length;
    const feature = featureIndex.get(node.f);
    if (feature === undefined) throw new Error(`tree splits on unknown feature ${node.f}`);
    tree.splitFeature.push(feature);
    tree.threshold.push(node.t);
    tree.leftChild.push(0);
    tree.rightChild.push(0);
    tree.internalValue.push(0);
    const left = reaching.filter((row) => row[node.f] <= node.t);
    const right = reaching.filter((row) => row[node.f] > node.t);
    const l = visit(node.l, left);
    const r = visit(node.r, right);
    tree.leftChild[i] = l.ref;
    tree.rightChild[i] = r.ref;
    const total = left.length + right.length;
    tree.internalValue[i] = total === 0 ? (l.value + r.value) / 2 : (left.length * l.value + right.length * r.value) / total;
    return { ref: i, value: tree.internalValue[i] };
  };
  visit(spec, rows);
  return tree;
}

/** Placeholder conformal threshold. Replace it with `withConformal` once valid scores exist. */
export function buildModel(trainRows: readonly Features[]): ModelBundle {
  const featureIndex = new Map(FEATURE_SPECS.map((spec, i) => [spec.name, i]));
  const trees = TREE_SPECS.map((spec) => flatten(spec, trainRows, featureIndex));
  return {
    version: "fixture-1 (synthetic, hand-built trees)",
    trainedAt: FIXED_TIME,
    features: [...FEATURE_SPECS],
    trees,
    bias: trees.reduce((sum, tree) => sum + tree.internalValue[0], 0),
    calibration: { x: [...CALIBRATION.x], y: [...CALIBRATION.y] },
    bands: { ...BANDS },
    conformal: { alpha: ALPHA, qhat: 0.5 },
  };
}

/** Split conformal quantile of nonconformity (1 - probability of the true class) on held-out claims. */
export function withConformal(model: ModelBundle, probabilities: readonly number[], isFraud: readonly boolean[]): ModelBundle {
  const scores = probabilities.map((p, i) => (isFraud[i] ? 1 - p : p)).sort((a, b) => a - b);
  const k = Math.ceil((scores.length + 1) * (1 - ALPHA));
  const qhat = k <= scores.length ? scores[k - 1] : 1;
  return { ...model, conformal: { alpha: ALPHA, qhat: round(qhat, 4) } };
}

/** Sum of absolute z-scores over all features: a simple unsupervised anomaly score. */
export function anomalyScores(rows: readonly Features[]): number[] {
  const names = FEATURE_SPECS.map((spec) => spec.name);
  const stats = names.map((name) => {
    const values = rows.map((row) => row[name]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length);
    return { name, mean, sd };
  });
  return rows.map((row) => stats.reduce((sum, s) => sum + (s.sd === 0 ? 0 : Math.abs((row[s.name] - s.mean) / s.sd)), 0));
}
