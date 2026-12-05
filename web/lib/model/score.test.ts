import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CaseFile, ModelBundle, ScoreResult, type Contribution } from "@/lib/contracts";
import { syntheticBundle, tinyBundle } from "@/tests/fixtures/model-bundles";
import { createModel, FeatureVectorError, NEGLIGIBLE_CONTRIBUTION } from "./score";

/**
 * Every expectation for the tiny bundle was worked out by hand from the trees in
 * tests/fixtures/model-bundles.ts. Raw scores and contributions are dyadic rationals, so they are
 * asserted with exact equality. Probabilities that pass through exp() are asserted to 12 places.
 */
const PLACES = 12;
const TINY = createModel(tinyBundle());

function vector(speed: number, amount: number, age: number): Record<string, number> {
  return { speed, amount, age };
}

function contribution(feature: string, value: number, amount: number): Contribution {
  return { feature, value, contribution: amount };
}

/** The tiny bundle with a different calibration, band cut points or conformal quantile. */
function variant(change: Partial<Pick<ModelBundle, "calibration" | "bands" | "conformal">>) {
  return createModel({ ...tinyBundle(), ...change });
}

/** Scored at raw = 0, where sigmoid is exactly 0.5, so a knot at x = 0.5 sets p exactly. */
const AT_ZERO = vector(2, 1, 3);

/**
 * bias + sum(contributions) must reproduce raw, up to what the cutoff left out (less than
 * NEGLIGIBLE_CONTRIBUTION for each feature) and a little rounding.
 */
function expectInvariant(bias: number, result: ScoreResult, featureCount: number, label: string): void {
  const total = result.contributions.reduce((sum, c) => sum + c.contribution, 0);
  const tolerance = featureCount * NEGLIGIBLE_CONTRIBUTION + 1e-12;
  expect(Math.abs(bias + total - result.raw), label).toBeLessThanOrEqual(tolerance);
}

/** The tiny bundle plus a fourth feature, dust, that one extra tree turns into a contribution of exactly leaf. */
function withDust(leaf: number) {
  const bundle = tinyBundle();
  bundle.features.push({ name: "dust", description: "test feature", kind: "numeric" });
  bundle.trees.push({
    splitFeature: [3],
    threshold: [0.5],
    leftChild: [-1],
    rightChild: [-2],
    internalValue: [0],
    leafValue: [leaf, 0],
  });
  return createModel(bundle);
}

describe("hand-computed scores on the tiny bundle", () => {
  it("scores a low-risk claim: negative raw, clear, zero contribution dropped", () => {
    const result = TINY.score(vector(0.5, 0.25, 1));
    expect(result.raw).toBe(-1.25);
    expect(result.probability).toBeCloseTo(0.17648349529619364, PLACES);
    expect(result.band).toBe("low");
    expect(result.conformal).toBe("clear");
    expect(result.contributions).toEqual([
      contribution("amount", 0.25, -1.25),
      contribution("speed", 0.5, -0.5),
    ]);
  });

  it("scores a high-risk claim: critical band, flagged, ties broken by feature name", () => {
    const result = TINY.score(vector(2, 2, 3));
    expect(result.raw).toBe(1);
    expect(result.probability).toBeCloseTo(0.9043525126025086, PLACES);
    expect(result.band).toBe("critical");
    expect(result.conformal).toBe("flag");
    // age (+0.25) and speed (-0.25) tie on magnitude; age sorts first by name but speed comes first in the model.
    expect(result.contributions).toEqual([
      contribution("amount", 2, 0.5),
      contribution("age", 3, 0.25),
      contribution("speed", 2, -0.25),
    ]);
  });

  it("lands exactly on the middle calibration knot when raw is 0", () => {
    const result = TINY.score(AT_ZERO);
    expect(result.raw).toBe(0);
    expect(result.probability).toBe(0.5);
    expect(result.band).toBe("high");
    expect(result.conformal).toBe("uncertain");
    expect(result.contributions).toEqual([
      contribution("amount", 1, -0.5),
      contribution("age", 3, 0.25),
      contribution("speed", 2, -0.25),
    ]);
  });

  it("holds the first calibration value below the first knot", () => {
    const result = TINY.score(vector(0.5, 0.25, 3));
    expect(result.raw).toBe(-2);
    expect(result.probability).toBe(0.0625);
    expect(result.band).toBe("low");
    expect(result.conformal).toBe("clear");
    expect(result.contributions).toEqual([
      contribution("speed", 0.5, -1.5),
      contribution("amount", 0.25, -1.25),
      contribution("age", 3, 0.25),
    ]);
  });

  it("holds the last calibration value above the last knot", () => {
    const result = TINY.score(vector(5, 2, 3));
    expect(result.raw).toBe(3);
    expect(result.probability).toBe(0.9375);
    expect(result.band).toBe("critical");
    expect(result.conformal).toBe("flag");
    expect(result.contributions).toEqual([
      contribution("speed", 5, 1.75),
      contribution("amount", 2, 0.5),
      contribution("age", 3, 0.25),
    ]);
  });
});

describe("split comparison", () => {
  it("sends a value exactly at a threshold to the left child", () => {
    // Every feature sits on a cut point (speed 1, amount 0.5, age 2): all splits go left.
    const result = TINY.score(vector(1, 0.5, 2));
    expect(result.raw).toBe(-1.25);
    expect(result.contributions).toEqual([
      contribution("amount", 0.5, -1.25),
      contribution("speed", 1, -0.5),
    ]);
  });

  it("sends a value one step above a threshold to the right child", () => {
    const above = (value: number): number => value + Math.abs(value) * Number.EPSILON;
    const result = TINY.score(vector(above(1), 0.25, above(2)));
    expect(above(1)).toBeGreaterThan(1);
    expect(above(2)).toBeGreaterThan(2);
    expect(result.raw).toBe(0);
    expect(result.contributions).toEqual([
      contribution("amount", 0.25, -0.5),
      contribution("age", above(2), 0.25),
      contribution("speed", above(1), -0.25),
    ]);
  });
});

describe("calibration", () => {
  it.each([
    ["the first knot", { x: [0.5, 0.75], y: [0.25, 0.75] }, 0.25],
    ["the last knot", { x: [0.25, 0.5], y: [0.25, 0.75] }, 0.75],
    ["an interior knot", { x: [0.25, 0.5, 0.75], y: [0.125, 0.375, 0.875] }, 0.375],
    ["the middle of a segment", { x: [0.25, 0.75], y: [0.5, 1] }, 0.75],
  ])("maps p = 0.5 exactly at %s", (_name, calibration, expected) => {
    expect(variant({ calibration }).score(AT_ZERO).probability).toBe(expected);
  });

  it("agrees with a linear-scan interpolation over many knots and inputs", () => {
    const x = [0, 0.05, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 0.95, 1];
    const y = [0, 0.01, 0.02, 0.1, 0.1, 0.4, 0.55, 0.9, 0.95, 1];
    const model = variant({ calibration: { x, y } });
    const reference = (p: number): number => {
      if (p <= x[0]) return y[0];
      for (let i = 1; i < x.length; i += 1) {
        if (p <= x[i]) return y[i - 1] + ((p - x[i - 1]) / (x[i] - x[i - 1])) * (y[i] - y[i - 1]);
      }
      return y[y.length - 1];
    };
    const levels = [0, 0.25, 0.5, 1, 1.5, 2, 3, 5];
    let checked = 0;
    for (const speed of levels) {
      for (const amount of levels) {
        for (const age of levels) {
          const result = model.score(vector(speed, amount, age));
          const p0 = 1 / (1 + Math.exp(-result.raw));
          expect(result.probability).toBeCloseTo(reference(p0), 12);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(levels.length ** 3);
  });

  it("is non-decreasing in raw, because the knots and the sigmoid are", () => {
    const levels = [0, 0.25, 0.5, 1, 1.5, 2, 3, 5];
    const scored = levels.flatMap((speed) =>
      levels.flatMap((amount) => levels.map((age) => TINY.score(vector(speed, amount, age)))),
    );
    scored.sort((a, b) => a.raw - b.raw);
    for (let i = 1; i < scored.length; i += 1) {
      expect(scored[i].probability).toBeGreaterThanOrEqual(scored[i - 1].probability);
    }
  });

  it("stays finite for raw scores of about 1000 in either direction", () => {
    const bundle = tinyBundle();
    bundle.trees[2] = { ...bundle.trees[2], leafValue: [-1000, 1000] };
    const model = createModel(bundle);
    const low = model.score(AT_ZERO);
    const high = model.score(vector(2, 2, 3));
    expect(low.raw).toBe(-999.5);
    expect(low.probability).toBe(0.0625);
    expect(high.raw).toBe(1000.5);
    expect(high.probability).toBe(0.9375);
    expect(low.contributions[0]).toEqual(contribution("amount", 1, -1000));
  });
});

describe("band cut points", () => {
  /** Calibration that returns exactly p when raw is 0. */
  const returning = (p: number) => ({ x: [0, 0.5, 1], y: [0, p, 1] });

  it.each([
    ["medium", 0.2, "medium", "low"],
    ["high", 0.5, "high", "medium"],
    ["critical", 0.8, "critical", "high"],
  ])("moves up exactly at the %s cut point %s", (_name, cut, atCut, justBelow) => {
    expect(variant({ calibration: returning(cut) }).score(AT_ZERO).band).toBe(atCut);
    expect(variant({ calibration: returning(cut - 1e-9) }).score(AT_ZERO).band).toBe(justBelow);
  });

  it("puts probability 0 in low", () => {
    expect(variant({ calibration: returning(0) }).score(AT_ZERO).band).toBe("low");
  });
});

describe("conformal labels", () => {
  const returning = (p: number) => ({ x: [0, 0.5, 1], y: [0, p, 1] });

  it.each([
    ["only fraud in the set", 0.9, 0.2, "flag"],
    ["only honest in the set", 0.1, 0.2, "clear"],
    ["both classes in the set", 0.5, 0.6, "uncertain"],
    ["neither class in the set", 0.5, 0.3, "uncertain"],
    ["p equal to qhat counts as honest", 0.25, 0.25, "clear"],
    ["1 - p equal to qhat counts as fraud", 0.75, 0.25, "flag"],
    ["p and 1 - p both equal to qhat", 0.5, 0.5, "uncertain"],
  ])("labels %s", (_name, p, qhat, expected) => {
    const model = variant({
      calibration: returning(p),
      conformal: { alpha: 0.1, qhat },
    });
    expect(model.score(AT_ZERO).conformal).toBe(expected);
  });
});

describe("path attribution", () => {
  const levels = [0, 0.5, 1, 2, 3, 4];
  const grid = levels.flatMap((speed) =>
    levels.flatMap((amount) => levels.map((age) => vector(speed, amount, age))),
  );

  it("makes bias plus the contributions equal the raw score for every grid vector", () => {
    const bias = tinyBundle().bias;
    for (const features of grid) {
      expectInvariant(bias, TINY.score(features), 3, JSON.stringify(features));
    }
  });

  it("lists only contributions at or above the cutoff, sorted by magnitude then by name", () => {
    for (const features of grid) {
      const { contributions } = TINY.score(features);
      expect(contributions.every((c) => Math.abs(c.contribution) >= NEGLIGIBLE_CONTRIBUTION)).toBe(true);
      for (let i = 1; i < contributions.length; i += 1) {
        const [before, after] = [contributions[i - 1], contributions[i]];
        const magnitude = Math.abs(before.contribution) - Math.abs(after.contribution);
        expect(magnitude >= 0 && (magnitude > 0 || before.feature < after.feature)).toBe(true);
      }
    }
  });

  it.each([
    ["just under the cutoff", NEGLIGIBLE_CONTRIBUTION * 0.999, false],
    ["exactly at the cutoff", NEGLIGIBLE_CONTRIBUTION, true],
    ["just over the cutoff", NEGLIGIBLE_CONTRIBUTION * 1.001, true],
    ["just under the cutoff, negative", -NEGLIGIBLE_CONTRIBUTION * 0.999, false],
    ["just over the cutoff, negative", -NEGLIGIBLE_CONTRIBUTION * 1.001, true],
  ])("handles a contribution %s", (_name, leaf, listed) => {
    const result = withDust(leaf).score({ ...AT_ZERO, dust: 0 });
    const base = TINY.score(AT_ZERO).contributions;
    expect(result.raw).toBe(leaf);
    expect(result.contributions).toEqual(listed ? [...base, contribution("dust", 0, leaf)] : base);
    expectInvariant(tinyBundle().bias, result, 4, "dust");
  });

  it("reports the input value next to each contribution", () => {
    const { contributions } = TINY.score(vector(2, 2, 3));
    const values = Object.fromEntries(contributions.map((c) => [c.feature, c.value]));
    expect(values).toEqual({ speed: 2, amount: 2, age: 3 });
  });

  it("returns results that satisfy the ScoreResult contract", () => {
    for (const features of grid) expect(ScoreResult.safeParse(TINY.score(features)).success).toBe(true);
  });

  it("counts a tree that never splits towards raw but not towards any feature", () => {
    const bundle = tinyBundle();
    bundle.trees.push({
      splitFeature: [],
      threshold: [],
      leftChild: [],
      rightChild: [],
      internalValue: [],
      leafValue: [0.25],
    });
    bundle.bias += 0.25;
    const result = createModel(bundle).score(AT_ZERO);
    expect(result.raw).toBe(0.25);
    expect(result.contributions).toEqual(TINY.score(AT_ZERO).contributions);
  });
});

describe("feature vector validation", () => {
  const rejects = (features: Record<string, number>): FeatureVectorError => {
    try {
      TINY.score(features);
    } catch (error) {
      expect(error).toBeInstanceOf(FeatureVectorError);
      return error as FeatureVectorError;
    }
    throw new Error("expected scoring to throw");
  };

  it("rejects an unknown feature name and names it", () => {
    const error = rejects({ ...AT_ZERO, bogus: 1 });
    expect(error.unknown).toEqual(["bogus"]);
    expect(error.missing).toEqual([]);
    expect(error.message).toContain("bogus");
  });

  it("rejects a missing feature and names it", () => {
    const error = rejects({ speed: 1, amount: 1 });
    expect(error.missing).toEqual(["age"]);
    expect(error.unknown).toEqual([]);
  });

  it("reports a misspelt name as one unknown and one missing", () => {
    const error = rejects({ speed: 1, amount: 1, agee: 1 });
    expect(error.unknown).toEqual(["agee"]);
    expect(error.missing).toEqual(["age"]);
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["a string", "1" as unknown as number],
    ["null", null as unknown as number],
  ])("rejects %s as a value", (_name, value) => {
    const error = rejects({ ...AT_ZERO, amount: value });
    expect(error.nonFinite).toEqual(["amount"]);
  });

  it("rejects an empty vector listing every feature as missing", () => {
    expect(rejects({}).missing).toEqual(["speed", "amount", "age"]);
  });

  it("treats a __proto__ key from JSON as unknown instead of reading through the prototype", () => {
    const hostile = JSON.parse('{"speed":1,"amount":1,"age":1,"__proto__":1}') as Record<string, number>;
    expect(rejects(hostile).unknown).toEqual(["__proto__"]);
  });

  it("does not read inherited properties as features", () => {
    const inherited = Object.assign(Object.create({ age: 3 }) as Record<string, number>, { speed: 1, amount: 1 });
    expect(rejects(inherited).missing).toEqual(["age"]);
  });
});

describe("purity", () => {
  it("does not modify its input and leaves no state between calls", () => {
    const input = Object.freeze(vector(2, 1, 3));
    const first = TINY.score(input);
    TINY.score(vector(0.5, 0.25, 1));
    const second = TINY.score(input);
    expect(second).toEqual(first);
    expect(second.contributions).not.toBe(first.contributions);
    first.contributions.length = 0;
    expect(TINY.score(input).contributions).toHaveLength(3);
  });

  it("recovers after a rejected vector", () => {
    expect(() => TINY.score({ speed: Number.NaN, amount: 1, age: 1 })).toThrow(FeatureVectorError);
    expect(TINY.score(AT_ZERO).raw).toBe(0);
  });

  it("exposes the model features and version", () => {
    expect(TINY.version).toBe("tiny-test-1");
    expect(TINY.featureNames).toEqual(["speed", "amount", "age"]);
    expect(TINY.hasFeature("age")).toBe(true);
    expect(TINY.hasFeature("toString")).toBe(false);
  });
});

describe("larger forests", () => {
  const dir = join(process.cwd(), "tests", "fixtures", "data");
  const bundle = ModelBundle.parse(JSON.parse(readFileSync(join(dir, "model.json"), "utf8")));
  const model = createModel(bundle);

  it("keeps bias plus contributions equal to raw on random vectors", () => {
    const forest = syntheticBundle({ trees: 40, depth: 5, features: 12, seed: 7 });
    const big = createModel(forest);
    let state = 12345;
    const next = (): number => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state / 4294967296;
    };
    for (let n = 0; n < 200; n += 1) {
      const features = Object.fromEntries(big.featureNames.map((name) => [name, next()]));
      expectInvariant(forest.bias, big.score(features), big.featureNames.length, `vector ${n}`);
    }
  });

  it("reproduces the stored risk of every fixture case", () => {
    const cases = CaseFile.array().parse(JSON.parse(readFileSync(join(dir, "cases.json"), "utf8")));
    expect(cases.length).toBeGreaterThan(100);
    for (const c of cases) {
      const result = model.score(c.features);
      expect(result.raw, c.id).toBeCloseTo(c.risk.raw, 9);
      expect(result.probability, c.id).toBeCloseTo(c.risk.probability, 9);
      expect(result.band, c.id).toBe(c.risk.band);
      expect(result.conformal, c.id).toBe(c.risk.conformal);
    }
  });
});
