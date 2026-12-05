/**
 * Model bundles built in code for the scorer tests.
 *
 * tinyBundle is small enough to score by hand: every leaf, node value and cut point is a dyadic
 * rational, so raw scores and contributions are exact in binary floating point.
 * syntheticBundle makes a large deterministic forest for the speed check.
 */
import type { ModelBundle, Tree } from "@/lib/contracts";

const TRAINED_AT = "2026-01-01T00:00:00Z";

const TINY_TREES: readonly Tree[] = [
  {
    // speed <= 1 ? (amount <= 0.5 ? leaf0 : leaf1) : leaf2
    splitFeature: [0, 1],
    threshold: [1, 0.5],
    leftChild: [1, -1],
    rightChild: [-3, -2],
    internalValue: [0.25, -0.25],
    leafValue: [-1, 0.5, 1],
  },
  {
    // age <= 2 ? leaf0 : (speed <= 3 ? leaf1 : leaf2)
    splitFeature: [2, 0],
    threshold: [2, 3],
    leftChild: [-1, -2],
    rightChild: [1, -3],
    internalValue: [0.25, 0.5],
    leafValue: [0.25, -0.5, 1.5],
  },
  {
    // amount <= 1 ? leaf0 : leaf1
    splitFeature: [1],
    threshold: [1],
    leftChild: [-1],
    rightChild: [-2],
    internalValue: [0],
    leafValue: [-0.5, 0.5],
  },
];

/**
 * Features are listed as speed, amount, age so that alphabetical order (age, amount, speed) differs
 * from model order, which is what the tie-breaking tests need. bias is the sum of the three root
 * values: 0.25 + 0.25 + 0.
 */
const TINY_BUNDLE: ModelBundle = {
  version: "tiny-test-1",
  trainedAt: TRAINED_AT,
  features: [
    { name: "speed", description: "test feature", kind: "numeric" },
    { name: "amount", description: "test feature", kind: "numeric" },
    { name: "age", description: "test feature", kind: "numeric" },
  ],
  trees: [...TINY_TREES],
  bias: 0.5,
  calibration: { x: [0.125, 0.5, 0.75], y: [0.0625, 0.5, 0.9375] },
  bands: { medium: 0.2, high: 0.5, critical: 0.8 },
  conformal: { alpha: 0.1, qhat: 0.75 },
};

/** A fresh deep copy, so a test can break it without touching any other test. */
export function tinyBundle(): ModelBundle {
  return structuredClone(TINY_BUNDLE);
}

/** mulberry32: a small seeded generator, so the forest is the same on every run. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A complete binary tree of the given depth in heap order, with leaf means as node values. */
function completeTree(depth: number, featureCount: number, random: () => number): Tree {
  const internal = 2 ** depth - 1;
  const leafCount = 2 ** depth;
  const firstLeafParent = 2 ** (depth - 1) - 1;
  const leafValue = Array.from({ length: leafCount }, () => random() * 2 - 1);
  const splitFeature = Array.from({ length: internal }, () => Math.floor(random() * featureCount));
  const threshold = Array.from({ length: internal }, () => random());
  const leftChild: number[] = [];
  const rightChild: number[] = [];
  for (let i = 0; i < internal; i += 1) {
    if (i < firstLeafParent) {
      leftChild.push(2 * i + 1);
      rightChild.push(2 * i + 2);
    } else {
      const firstLeaf = 2 * (i - firstLeafParent);
      leftChild.push(~firstLeaf);
      rightChild.push(~(firstLeaf + 1));
    }
  }
  const internalValue = new Array<number>(internal).fill(0);
  const mean = (child: number): number =>
    child >= 0 ? internalValue[child] : leafValue[~child];
  for (let i = internal - 1; i >= 0; i -= 1) {
    internalValue[i] = (mean(leftChild[i]) + mean(rightChild[i])) / 2;
  }
  return { splitFeature, threshold, leftChild, rightChild, internalValue, leafValue };
}

export interface SyntheticOptions {
  readonly trees: number;
  readonly depth: number;
  readonly features: number;
  readonly seed: number;
}

/** A valid bundle with random splits. Features are meant to be drawn uniformly from [0, 1). */
export function syntheticBundle({ trees, depth, features, seed }: SyntheticOptions): ModelBundle {
  const random = seededRandom(seed);
  const forest = Array.from({ length: trees }, () => completeTree(depth, features, random));
  return {
    version: `synthetic-${trees}x${depth}`,
    trainedAt: TRAINED_AT,
    features: Array.from({ length: features }, (_, i) => ({
      name: `f${String(i).padStart(2, "0")}`,
      description: "synthetic feature",
      kind: "numeric" as const,
    })),
    trees: forest,
    bias: forest.reduce((sum, tree) => sum + tree.internalValue[0], 0),
    calibration: { x: [0, 0.25, 0.5, 0.75, 1], y: [0, 0.1, 0.4, 0.8, 1] },
    bands: { medium: 0.2, high: 0.5, critical: 0.8 },
    conformal: { alpha: 0.1, qhat: 0.7 },
  };
}
