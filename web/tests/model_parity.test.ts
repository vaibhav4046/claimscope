import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Band, ConformalLabel, Contribution, ModelBundle } from "@/lib/contracts";
import { loadModel } from "@/lib/model";

/**
 * Parity between the Python reference (pipeline/src/claimscope/models) and the TypeScript scorer.
 * web/data/model.json and web/tests/fixtures/model_golden.json are written together by the model
 * stage. Raw scores, probabilities and contributions must agree to 1e-9; bands and conformal
 * labels must match exactly, and contributions must list the same features in the same order
 * (see expectSameContributions for how near-ties are treated).
 *
 * Like contracts.test.ts, the suite is skipped while the artifacts are absent, and
 * REQUIRE_ARTIFACTS=1 turns a missing file into a failure.
 */
const MODEL_PATH = join(process.cwd(), "data", "model.json");
const GOLDEN_PATH = join(process.cwd(), "tests", "fixtures", "model_golden.json");
const REQUIRED = process.env.REQUIRE_ARTIFACTS === "1";
const TOLERANCE = 1e-9;
/** Fewer vectors than this would not exercise the trees, so a near-empty golden file is an error. */
const MIN_VECTORS = 20;

const Golden = z.object({
  version: z.string(),
  vectors: z.array(
    z.object({
      features: z.record(z.string(), z.number()),
      raw: z.number(),
      probability: z.number(),
      band: Band,
      conformal: ConformalLabel,
      contributions: z.array(Contribution),
    }),
  ),
});

const present = existsSync(MODEL_PATH) && existsSync(GOLDEN_PATH);
const golden = present ? Golden.parse(JSON.parse(readFileSync(GOLDEN_PATH, "utf8"))) : undefined;
const model = present ? loadModel(MODEL_PATH) : undefined;
const bias = present ? ModelBundle.parse(JSON.parse(readFileSync(MODEL_PATH, "utf8"))).bias : 0;

function expectClose(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(TOLERANCE);
}

type Contributions = ReadonlyArray<z.infer<typeof Contribution>>;

/**
 * Same features, values within tolerance, and magnitudes that never increase down the list.
 * Two contributions closer than the tolerance (but not equal) may swap places between languages,
 * so for each adjacent pair in the reference the order is only enforced when the pair is exactly
 * tied (then the name decides) or clearly apart.
 */
function expectSameContributions(actual: Contributions, expected: Contributions, label: string): void {
  expect([...actual.map((c) => c.feature)].sort(), `${label} feature set`).toEqual(
    [...expected.map((c) => c.feature)].sort(),
  );
  const reference = new Map(expected.map((c) => [c.feature, c]));
  for (const c of actual) {
    const want = reference.get(c.feature);
    if (want === undefined) throw new Error(`${label}: ${c.feature} is not in the reference`);
    expectClose(c.value, want.value, `${label} ${c.feature} value`);
    expectClose(c.contribution, want.contribution, `${label} ${c.feature} contribution`);
  }
  for (let i = 1; i < actual.length; i += 1) {
    const drop = Math.abs(actual[i - 1].contribution) - Math.abs(actual[i].contribution);
    expect(drop, `${label} magnitude must not increase at position ${i}`).toBeGreaterThanOrEqual(-TOLERANCE);
  }
  const position = new Map(actual.map((c, i) => [c.feature, i]));
  for (let i = 1; i < expected.length; i += 1) {
    const gap = Math.abs(expected[i - 1].contribution) - Math.abs(expected[i].contribution);
    const ambiguous = gap !== 0 && Math.abs(gap) <= TOLERANCE;
    if (ambiguous) continue;
    expect(
      position.get(expected[i - 1].feature),
      `${label} ${expected[i - 1].feature} must come before ${expected[i].feature}`,
    ).toBeLessThan(position.get(expected[i].feature) ?? Number.NEGATIVE_INFINITY);
  }
}

describe.skipIf(!present && !REQUIRED)("model parity with the Python reference", () => {
  it("finds both artifacts", () => {
    expect(existsSync(MODEL_PATH), `${MODEL_PATH} is missing`).toBe(true);
    expect(existsSync(GOLDEN_PATH), `${GOLDEN_PATH} is missing`).toBe(true);
  });

  it.skipIf(!present)("has golden vectors generated from this model", () => {
    expect(golden?.version).toBe(model?.version);
    expect(golden?.vectors.length).toBeGreaterThanOrEqual(MIN_VECTORS);
  });

  it.skipIf(!present)("has golden contributions that add up to the raw score with the bias", () => {
    for (const [i, vector] of (golden?.vectors ?? []).entries()) {
      const total = vector.contributions.reduce((sum, c) => sum + c.contribution, 0);
      expectClose(bias + total, vector.raw, `vector ${i} bias plus contributions`);
    }
  });

  it.each((golden?.vectors ?? []).map((vector, i) => [`vector ${i}`, vector] as const))(
    "scores %s like the reference",
    (label, vector) => {
      const result = model?.score(vector.features);
      if (result === undefined) throw new Error("model was not loaded");
      expectClose(result.raw, vector.raw, `${label} raw`);
      expectClose(result.probability, vector.probability, `${label} probability`);
      expect(result.band, `${label} band`).toBe(vector.band);
      expect(result.conformal, `${label} conformal`).toBe(vector.conformal);
      expectSameContributions(result.contributions, vector.contributions, label);
    },
  );
});
