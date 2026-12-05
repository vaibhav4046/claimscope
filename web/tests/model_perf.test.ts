import { describe, expect, it } from "vitest";
import { createModel } from "@/lib/model";
import { syntheticBundle } from "./fixtures/model-bundles";

/**
 * A speed regression guard, not a benchmark. A 300-tree depth-6 forest takes tens of microseconds
 * per call on a laptop; the bound is two orders of magnitude looser so a busy CI machine passes
 * while an accidental quadratic step or per-call recompilation does not.
 */
const TREES = 300;
const DEPTH = 6;
const FEATURES = 45;
const MAX_MEAN_MS = 5;
const WARMUP_CALLS = 200;
const TIMED_CALLS = 2000;

/** Deterministic pseudo-random numbers in [0, 1), so every run scores the same vectors. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe("scoring speed", () => {
  const model = createModel(syntheticBundle({ trees: TREES, depth: DEPTH, features: FEATURES, seed: 20260101 }));
  const next = lcg(99);
  const vectors = Array.from({ length: 64 }, () =>
    Object.fromEntries(model.featureNames.map((name) => [name, next()])),
  );

  it("compiles a forest of the expected size and scores it with real attributions", () => {
    expect(model.featureNames).toHaveLength(FEATURES);
    const result = model.score(vectors[0]);
    expect(result.contributions.length).toBeGreaterThan(10);
  });

  it(`scores ${TREES} trees of depth ${DEPTH} in under ${MAX_MEAN_MS} ms per call`, () => {
    for (let i = 0; i < WARMUP_CALLS; i += 1) model.score(vectors[i % vectors.length]);
    let checksum = 0;
    const start = performance.now();
    for (let i = 0; i < TIMED_CALLS; i += 1) checksum += model.score(vectors[i % vectors.length]).raw;
    const meanMs = (performance.now() - start) / TIMED_CALLS;
    expect(Number.isFinite(checksum)).toBe(true);
    expect(meanMs, `mean ${meanMs.toFixed(4)} ms per call`).toBeLessThan(MAX_MEAN_MS);
  });
});
