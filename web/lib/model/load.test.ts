import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ModelBundle } from "@/lib/contracts";
import { tinyBundle } from "@/tests/fixtures/model-bundles";
import { loadModel } from "./load";
import { createModel } from "./score";
import { ModelBundleError } from "./validate";

const FIXTURE_MODEL = join(process.cwd(), "tests", "fixtures", "data", "model.json");

let scratch = "";
let fileCount = 0;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "claimscope-model-"));
});

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** Write JSON text to a new file in the scratch directory and return its path. */
function writeFile(text: string): string {
  fileCount += 1;
  const path = join(scratch, `model-${fileCount}.json`);
  writeFileSync(path, text);
  return path;
}

describe("loadModel", () => {
  it("loads, validates and compiles the fixture bundle", () => {
    const model = loadModel(FIXTURE_MODEL);
    expect(model.version).toContain("fixture-1");
    expect(model.featureNames).toHaveLength(20);
  });

  it("returns the same compiled model for the same path", () => {
    expect(loadModel(FIXTURE_MODEL)).toBe(loadModel(FIXTURE_MODEL));
  });

  it("reads model.json from CLAIMSCOPE_DATA_DIR when no path is given", () => {
    const previous = process.env.CLAIMSCOPE_DATA_DIR;
    process.env.CLAIMSCOPE_DATA_DIR = join(process.cwd(), "tests", "fixtures", "data");
    try {
      expect(loadModel()).toBe(loadModel(FIXTURE_MODEL));
    } finally {
      if (previous === undefined) delete process.env.CLAIMSCOPE_DATA_DIR;
      else process.env.CLAIMSCOPE_DATA_DIR = previous;
    }
  });

  it("names the path and the fix when the file is missing", () => {
    const path = join(scratch, "absent.json");
    expect(() => loadModel(path)).toThrow(ModelBundleError);
    expect(() => loadModel(path)).toThrow(/cannot read the model bundle at .*absent\.json; run `uv run python -m claimscope\.models`/);
  });

  it("rejects text that is not JSON", () => {
    expect(() => loadModel(writeFile("{not json"))).toThrow(/cannot read the model bundle/);
  });

  it("rejects JSON that does not match the ModelBundle schema and says which field", () => {
    const withoutBias: Record<string, unknown> = { ...tinyBundle() };
    delete withoutBias.bias;
    const path = writeFile(JSON.stringify(withoutBias));
    expect(() => loadModel(path)).toThrow(ModelBundleError);
    expect(() => loadModel(path)).toThrow(/failed validation[\s\S]*bias/);
  });

  it("rejects a threshold written as a number too large for a double", () => {
    const text = JSON.stringify(tinyBundle()).replace('"threshold":[1,0.5]', '"threshold":[1e999,0.5]');
    expect(text).toContain("1e999");
    expect(() => loadModel(writeFile(text))).toThrow(/failed validation/);
  });

  it("rejects a structurally broken bundle read from disk, and does not hang on a cycle", () => {
    const cyclic = tinyBundle();
    cyclic.trees[0].leftChild[1] = 0;
    expect(() => loadModel(writeFile(JSON.stringify(cyclic)))).toThrow(/internal node 0 is reached twice/);
  });

  it("does not cache a failed load, so fixing the file works", () => {
    const path = writeFile("{not json");
    expect(() => loadModel(path)).toThrow(ModelBundleError);
    writeFileSync(path, JSON.stringify(tinyBundle()));
    expect(loadModel(path).version).toBe("tiny-test-1");
  });
});

type Defect = readonly [name: string, mutate: (bundle: ModelBundle) => unknown, message: RegExp];

const DEFECTS: readonly Defect[] = [
  ["threshold shorter than splitFeature", (b) => b.trees[0].threshold.pop(), /tree 0: threshold has 1 entries but splitFeature has 2/],
  ["leftChild longer than splitFeature", (b) => b.trees[0].leftChild.push(-1), /tree 0: leftChild has 3 entries but splitFeature has 2/],
  ["rightChild shorter than splitFeature", (b) => b.trees[1].rightChild.pop(), /tree 1: rightChild has 1 entries but splitFeature has 2/],
  ["internalValue longer than splitFeature", (b) => b.trees[2].internalValue.push(0), /tree 2: internalValue has 2 entries but splitFeature has 1/],
  ["too few leaves", (b) => b.trees[0].leafValue.pop(), /tree 0: 2 internal nodes need 3 leaves but leafValue has 2/],
  ["split feature past the last feature", (b) => (b.trees[0].splitFeature[1] = 3), /tree 0: node 1 splits on feature 3, outside 0\.\.2/],
  ["negative split feature", (b) => (b.trees[1].splitFeature[0] = -1), /tree 1: node 0 splits on feature -1/],
  ["internal child past the last node", (b) => (b.trees[0].leftChild[0] = 2), /tree 0: node 0 points at internal node 2 of 2/],
  ["leaf child past the last leaf", (b) => (b.trees[0].rightChild[0] = -4), /tree 0: node 0 points at leaf 3 of 3/],
  // `~` converts to int32 first, so these used to wrap onto a valid or negative leaf and pass.
  ["leaf child just below int32", (b) => (b.trees[0].rightChild[0] = -2147483649), /tree 0: node 0 points at leaf 2147483648 of 3/],
  ["leaf child that wraps onto leaf 0", (b) => (b.trees[0].rightChild[0] = -4294967296), /tree 0: node 0 points at leaf 4294967295 of 3/],
  ["child pointing back at the root", (b) => (b.trees[0].leftChild[1] = 0), /internal node 0 is reached twice/],
  ["node that is its own child", (b) => (b.trees[0].leftChild[1] = 1), /internal node 1 is reached twice/],
  ["subtree with two parents", (b) => (b.trees[1].leftChild[0] = 1), /internal node 1 is reached twice/],
  ["leaf with two parents", (b) => (b.trees[0].rightChild[1] = -1), /leaf 0 is reached twice/],
  ["node no path reaches", (b) => (b.trees[0].leftChild[0] = -1), /1 internal nodes and 1 leaves cannot be reached from node 0/],
  ["duplicate feature name", (b) => (b.features[2].name = "speed"), /duplicate feature name "speed"/],
  ["bias that is not the sum of root values", (b) => (b.bias = 0.6), /bias is 0\.6 but the tree root values sum to 0\.5/],
  ["calibration y shorter than x", (b) => b.calibration.y.pop(), /x has 3 knots but y has 2/],
  ["calibration x with a repeated knot", (b) => (b.calibration.x[1] = 0.125), /x must strictly ascend/],
  ["calibration x in descending order", (b) => b.calibration.x.reverse(), /x must strictly ascend/],
  ["calibration y that decreases", (b) => (b.calibration.y[1] = 0.03), /y must not decrease/],
  ["bands out of order", (b) => (b.bands.medium = 0.6), /cut points must strictly ascend but medium is 0\.6/],
  ["two bands with the same cut point", (b) => (b.bands.high = 0.8), /cut points must strictly ascend/],
];

describe("structural validation at load", () => {
  it("accepts the unmodified tiny bundle", () => {
    expect(() => createModel(tinyBundle())).not.toThrow();
  });

  it.each(DEFECTS)("rejects %s", (_name, mutate, message) => {
    const bundle = tinyBundle();
    mutate(bundle);
    expect(() => createModel(bundle)).toThrow(ModelBundleError);
    expect(() => createModel(bundle)).toThrow(message);
  });
});
