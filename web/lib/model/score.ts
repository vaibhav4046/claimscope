/**
 * Browser-free scorer for the exported gradient-boosted tree bundle.
 *
 * Given a feature vector it returns the raw log-odds (sum of the leaf values reached), the
 * calibrated probability (sigmoid then piecewise-linear isotonic map), a risk band, a split
 * conformal label and Saabas path attributions per feature. The Python exporter and this file
 * implement the same arithmetic, so web/tests/model_parity.test.ts compares them on golden vectors.
 *
 * The trees are flattened into typed arrays once, so a call allocates only its result.
 */
import type { Band, ConformalLabel, Contribution, ModelBundle, ScoreFeaturesFn, Tree } from "@/lib/contracts";
import { assertValidBundle } from "./validate";

/**
 * A feature whose summed attribution is smaller than this in absolute value is left out of
 * contributions. A true zero can come out as 1e-17 in one language and exactly 0 in the other,
 * and this keeps both sides listing the same features. Python applies the same cutoff.
 */
export const NEGLIGIBLE_CONTRIBUTION = 1e-12;

/** A feature vector that does not match the model's feature list exactly. */
export class FeatureVectorError extends Error {
  constructor(
    readonly unknown: readonly string[],
    readonly missing: readonly string[],
    readonly nonFinite: readonly string[],
  ) {
    const parts = [
      ["unknown", unknown],
      ["missing", missing],
      ["not a finite number", nonFinite],
    ] as const;
    const detail = parts
      .filter(([, names]) => names.length > 0)
      .map(([label, names]) => `${label}: ${names.join(", ")}`)
      .join("; ");
    super(detail.length > 0 ? `invalid feature vector (${detail})` : "invalid feature vector");
    this.name = "FeatureVectorError";
  }
}

export interface Model {
  readonly version: string;
  /** Feature names in the order the trees index them. */
  readonly featureNames: readonly string[];
  hasFeature(name: string): boolean;
  readonly score: ScoreFeaturesFn;
}

/** All trees side by side. Node and leaf indices are global, so one walk needs no per-tree lookups. */
interface Forest {
  readonly roots: Int32Array;
  readonly feature: Int32Array;
  readonly threshold: Float64Array;
  /** Child >= 0 is a global node index; child < 0 is leaf ~child, a global leaf index. */
  readonly left: Int32Array;
  readonly right: Int32Array;
  readonly nodeValue: Float64Array;
  readonly leafValue: Float64Array;
  /** Output of trees that never split. They add to raw but explain nothing. */
  readonly constant: number;
}

function compileForest(trees: readonly Tree[]): Forest {
  const split = trees.filter((tree) => tree.splitFeature.length > 0);
  const nodeTotal = split.reduce((sum, tree) => sum + tree.splitFeature.length, 0);
  const leafTotal = split.reduce((sum, tree) => sum + tree.leafValue.length, 0);
  const forest = {
    roots: new Int32Array(split.length),
    feature: new Int32Array(nodeTotal),
    threshold: new Float64Array(nodeTotal),
    left: new Int32Array(nodeTotal),
    right: new Int32Array(nodeTotal),
    nodeValue: new Float64Array(nodeTotal),
    leafValue: new Float64Array(leafTotal),
    constant: trees.filter((tree) => tree.splitFeature.length === 0).reduce((sum, tree) => sum + tree.leafValue[0], 0),
  };
  let nodeBase = 0;
  let leafBase = 0;
  split.forEach((tree, t) => {
    const globalChild = (child: number): number => (child >= 0 ? child + nodeBase : ~(~child + leafBase));
    forest.roots[t] = nodeBase;
    tree.splitFeature.forEach((feature, i) => {
      forest.feature[nodeBase + i] = feature;
      forest.threshold[nodeBase + i] = tree.threshold[i];
      forest.left[nodeBase + i] = globalChild(tree.leftChild[i]);
      forest.right[nodeBase + i] = globalChild(tree.rightChild[i]);
      forest.nodeValue[nodeBase + i] = tree.internalValue[i];
    });
    forest.leafValue.set(tree.leafValue, leafBase);
    nodeBase += tree.splitFeature.length;
    leafBase += tree.leafValue.length;
  });
  return forest;
}

/**
 * Walk every tree for the vector in x. Returns raw (the sum of leaf values) and fills parts with
 * the Saabas attribution: each step down a path credits its split feature with the change in
 * node value, so the parts sum to raw minus the sum of the root values.
 * The loop ends because assertValidBundle proved every tree is a finite binary tree.
 */
function walkForest(forest: Forest, x: Float64Array, parts: Float64Array): number {
  parts.fill(0);
  let raw = forest.constant;
  for (let t = 0; t < forest.roots.length; t += 1) {
    let node = forest.roots[t];
    for (;;) {
      const feature = forest.feature[node];
      const next = x[feature] <= forest.threshold[node] ? forest.left[node] : forest.right[node];
      if (next >= 0) {
        parts[feature] += forest.nodeValue[next] - forest.nodeValue[node];
        node = next;
      } else {
        const leaf = forest.leafValue[~next];
        parts[feature] += leaf - forest.nodeValue[node];
        raw += leaf;
        break;
      }
    }
  }
  return raw;
}

/** Logistic function that never exponentiates a large positive number. */
function sigmoid(raw: number): number {
  if (raw >= 0) return 1 / (1 + Math.exp(-raw));
  const e = Math.exp(raw);
  return e / (1 + e);
}

/** Piecewise-linear map through the knots, held flat outside the first and last knot. */
function compileCalibration({ x, y }: ModelBundle["calibration"]): (p: number) => number {
  const xs = Float64Array.from(x);
  const ys = Float64Array.from(y);
  const last = xs.length - 1;
  return (p) => {
    if (p <= xs[0]) return ys[0];
    if (p >= xs[last]) return ys[last];
    // Invariant: xs[lo] <= p < xs[hi]. A p exactly on a knot lands in the segment that starts there.
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= p) lo = mid;
      else hi = mid;
    }
    return ys[lo] + ((p - xs[lo]) / (xs[hi] - xs[lo])) * (ys[hi] - ys[lo]);
  };
}

function bandFor({ medium, high, critical }: ModelBundle["bands"], p: number): Band {
  if (p >= critical) return "critical";
  if (p >= high) return "high";
  return p >= medium ? "medium" : "low";
}

/** Split conformal set on p: flag when only fraud is in the set, clear when only honest, else uncertain. */
function conformalFor(qhat: number, p: number): ConformalLabel {
  const includesFraud = 1 - p <= qhat;
  const includesHonest = p <= qhat;
  if (includesFraud === includesHonest) return "uncertain";
  return includesFraud ? "flag" : "clear";
}

/** Code-unit order, not locale order, so the sort matches the Python reference for every name. */
function compareNames(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** Features whose summed attribution reaches the cutoff, largest magnitude first, ties by name. */
function collectContributions(names: readonly string[], x: Float64Array, parts: Float64Array): Contribution[] {
  const out: Contribution[] = [];
  for (let i = 0; i < names.length; i += 1) {
    if (Math.abs(parts[i]) >= NEGLIGIBLE_CONTRIBUTION) out.push({ feature: names[i], value: x[i], contribution: parts[i] });
  }
  return out.sort(
    (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution) || compareNames(a.feature, b.feature),
  );
}

function diagnose(
  features: Readonly<Record<string, number>>,
  names: readonly string[],
  index: ReadonlyMap<string, number>,
): FeatureVectorError {
  const unknown = Object.keys(features).filter((key) => !index.has(key));
  const missing: string[] = [];
  const nonFinite: string[] = [];
  for (const name of names) {
    if (!Object.hasOwn(features, name)) missing.push(name);
    else if (!Number.isFinite(features[name])) nonFinite.push(name);
  }
  return new FeatureVectorError(unknown, missing, nonFinite);
}

/** Copy the vector into x in model order, or throw naming every unknown, missing and non-finite entry. */
function readVector(
  features: Readonly<Record<string, number>>,
  names: readonly string[],
  index: ReadonlyMap<string, number>,
  x: Float64Array,
): void {
  if (Object.keys(features).length !== names.length) throw diagnose(features, names, index);
  for (let i = 0; i < names.length; i += 1) {
    const value = Object.hasOwn(features, names[i]) ? features[names[i]] : Number.NaN;
    if (!Number.isFinite(value)) throw diagnose(features, names, index);
    x[i] = value;
  }
}

/** Validate the bundle and compile it. Throws ModelBundleError for a bundle that could mis-score. */
export function createModel(bundle: ModelBundle): Model {
  assertValidBundle(bundle);
  const forest = compileForest(bundle.trees);
  const calibrate = compileCalibration(bundle.calibration);
  const names = bundle.features.map((feature) => feature.name);
  const index = new Map(names.map((name, i) => [name, i] as const));
  const { bands, conformal } = bundle;
  // Scratch buffers are safe to share because score runs to completion without yielding.
  const x = new Float64Array(names.length);
  const parts = new Float64Array(names.length);
  return {
    version: bundle.version,
    featureNames: names,
    hasFeature: (name) => index.has(name),
    score(features) {
      readVector(features, names, index, x);
      const raw = walkForest(forest, x, parts);
      const probability = calibrate(sigmoid(raw));
      return {
        raw,
        probability,
        band: bandFor(bands, probability),
        conformal: conformalFor(conformal.qhat, probability),
        contributions: collectContributions(names, x, parts),
      };
    },
  };
}
