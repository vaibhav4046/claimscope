/**
 * Structural integrity checks for a ModelBundle that the zod schema cannot express. A bundle that
 * fails one of them would loop forever, read out of bounds or quietly mis-score, so the loader
 * refuses it. Every message names the part of the bundle and the defect.
 */
import type { ModelBundle, Tree } from "@/lib/contracts";

export class ModelBundleError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ModelBundleError";
  }
}

/** Slack for sums that Python and JavaScript may accumulate in a different order. */
const SUM_TOLERANCE = 1e-9;

function fail(where: string, message: string): never {
  throw new ModelBundleError(`model bundle is invalid: ${where}: ${message}`);
}

function checkFeatureNames(bundle: ModelBundle): void {
  const seen = new Set<string>();
  for (const { name } of bundle.features) {
    if (seen.has(name)) fail("features", `duplicate feature name ${JSON.stringify(name)}`);
    seen.add(name);
  }
}

function checkLengths(tree: Tree, where: string): void {
  const nodeCount = tree.splitFeature.length;
  const sized: ReadonlyArray<readonly [string, number]> = [
    ["threshold", tree.threshold.length],
    ["leftChild", tree.leftChild.length],
    ["rightChild", tree.rightChild.length],
    ["internalValue", tree.internalValue.length],
  ];
  for (const [name, length] of sized) {
    if (length !== nodeCount) fail(where, `${name} has ${length} entries but splitFeature has ${nodeCount}`);
  }
  if (tree.leafValue.length !== nodeCount + 1) {
    fail(where, `${nodeCount} internal nodes need ${nodeCount + 1} leaves but leafValue has ${tree.leafValue.length}`);
  }
}

/**
 * Depth-first walk from node 0 with explicit bounds checks. In a proper binary tree every internal
 * node and every leaf is reached exactly once: a repeat is a cycle or a shared subtree, a miss is
 * an orphan. This is also what guarantees that scoring a vector terminates.
 */
function checkShape(tree: Tree, featureCount: number, where: string): void {
  const nodeCount = tree.splitFeature.length;
  const leafCount = tree.leafValue.length;
  const seenNode = new Uint8Array(nodeCount);
  const seenLeaf = new Uint8Array(leafCount);
  seenNode[0] = 1;
  let nodesReached = 1;
  let leavesReached = 0;
  const pending = [0];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const feature = tree.splitFeature[node];
    if (feature < 0 || feature >= featureCount) {
      fail(where, `node ${node} splits on feature ${feature}, outside 0..${featureCount - 1}`);
    }
    for (const child of [tree.leftChild[node], tree.rightChild[node]]) {
      if (child >= 0) {
        if (child >= nodeCount) fail(where, `node ${node} points at internal node ${child} of ${nodeCount}`);
        if (seenNode[child] === 1) fail(where, `internal node ${child} is reached twice (cycle or shared subtree)`);
        seenNode[child] = 1;
        nodesReached += 1;
        pending.push(child);
      } else {
        // Not ~child: `~` converts to int32 first, so a child below -2^31 wraps onto a valid leaf.
        const leaf = -child - 1;
        if (leaf >= leafCount) fail(where, `node ${node} points at leaf ${leaf} of ${leafCount}`);
        if (seenLeaf[leaf] === 1) fail(where, `leaf ${leaf} is reached twice`);
        seenLeaf[leaf] = 1;
        leavesReached += 1;
      }
    }
  }
  if (nodesReached !== nodeCount || leavesReached !== leafCount) {
    fail(
      where,
      `${nodeCount - nodesReached} internal nodes and ${leafCount - leavesReached} leaves cannot be reached from node 0`,
    );
  }
}

function checkTree(tree: Tree, index: number, featureCount: number): void {
  const where = `tree ${index}`;
  checkLengths(tree, where);
  // A tree with no split is a single constant leaf; there is nothing to walk.
  if (tree.splitFeature.length > 0) checkShape(tree, featureCount, where);
}

/** The value a tree contributes before any split is taken: its root mean, or its only leaf. */
function rootValue(tree: Tree): number {
  return tree.splitFeature.length === 0 ? tree.leafValue[0] : tree.internalValue[0];
}

/** The contract defines bias as the sum of root values, which is what makes bias plus contributions equal raw. */
function checkBias(bundle: ModelBundle): void {
  const expected = bundle.trees.reduce((sum, tree) => sum + rootValue(tree), 0);
  if (Math.abs(expected - bundle.bias) > SUM_TOLERANCE * Math.max(1, Math.abs(expected))) {
    fail(
      "bias",
      `bias is ${bundle.bias} but the tree root values sum to ${expected}, so bias plus the contributions would not reproduce the raw score`,
    );
  }
}

function checkCalibration({ x, y }: ModelBundle["calibration"]): void {
  if (x.length !== y.length) fail("calibration", `x has ${x.length} knots but y has ${y.length}`);
  for (let i = 1; i < x.length; i += 1) {
    if (!(x[i] > x[i - 1])) fail("calibration", `x must strictly ascend but x[${i}] = ${x[i]} follows ${x[i - 1]}`);
    if (y[i] < y[i - 1]) fail("calibration", `y must not decrease but y[${i}] = ${y[i]} follows ${y[i - 1]}`);
  }
}

function checkBands({ medium, high, critical }: ModelBundle["bands"]): void {
  if (!(medium < high && high < critical)) {
    fail("bands", `cut points must strictly ascend but medium is ${medium}, high ${high}, critical ${critical}`);
  }
}

/** Throws a ModelBundleError naming the first defect. Returns normally only for a bundle that scores safely. */
export function assertValidBundle(bundle: ModelBundle): void {
  checkFeatureNames(bundle);
  bundle.trees.forEach((tree, index) => checkTree(tree, index, bundle.features.length));
  checkBias(bundle);
  checkCalibration(bundle.calibration);
  checkBands(bundle.bands);
}
