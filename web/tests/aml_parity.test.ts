import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { blendNameScore, loadSanctions, normaliseName, scoreNamePair, screenName } from "@/lib/aml";
import { ScreenRequest, ScreenResult } from "@/lib/contracts";

/**
 * Parity between the Python reference (pipeline/src/claimscope/aml) and the TypeScript runtime.
 * Regenerate the fixture with `uv run python -m claimscope.aml golden` after any change to the
 * index, the normaliser or the matcher. Strings, decisions and booleans must match exactly;
 * scores must agree to 1e-9 (the implementations use the same operation order, so the observed
 * difference is zero).
 */
const SCORE_TOLERANCE = 1e-9;
const Golden = z.object({
  indexVersion: z.string(),
  normaliser: z.array(z.object({ input: z.string(), output: z.string() })),
  pairs: z.array(
    z.object({
      a: z.string(),
      b: z.string(),
      jaroWinkler: z.number(),
      coverage: z.number(),
      trigram: z.number(),
      nameScore: z.number(),
    }),
  ),
  screens: z.array(z.object({ request: ScreenRequest, result: ScreenResult })),
});

const golden = Golden.parse(
  JSON.parse(readFileSync(join(process.cwd(), "tests", "fixtures", "aml_golden.json"), "utf8")),
);

function expectClose(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(
    SCORE_TOLERANCE,
  );
}

function expectSameResult(actual: ScreenResult, expected: ScreenResult, label: string): void {
  expect(actual.decision, `${label} decision`).toBe(expected.decision);
  expectClose(actual.topScore, expected.topScore, `${label} topScore`);
  expectClose(actual.thresholds.review, expected.thresholds.review, `${label} review`);
  expectClose(actual.thresholds.hit, expected.thresholds.hit, `${label} hit`);
  expect(actual.matches.map((m) => m.entryId), `${label} entry ids`).toEqual(
    expected.matches.map((m) => m.entryId),
  );
  actual.matches.forEach((match, i) => {
    const want = expected.matches[i];
    const where = `${label} match ${i}`;
    expect({ ...match, score: 0, reasons: { ...match.reasons, nameScore: 0 } }, where).toEqual({
      ...want,
      score: 0,
      reasons: { ...want.reasons, nameScore: 0 },
    });
    expectClose(match.score, want.score, `${where} score`);
    expectClose(match.reasons.nameScore, want.reasons.nameScore, `${where} nameScore`);
  });
}

describe("golden fixture", () => {
  it("was generated from the index that ships with the web app", () => {
    expect(golden.indexVersion).toBe(loadSanctions().version);
  });

  it("holds at least 300 vectors, 60 of them full screens", () => {
    const total = golden.normaliser.length + golden.pairs.length + golden.screens.length;
    expect(total).toBeGreaterThanOrEqual(300);
    expect(golden.screens.length).toBeGreaterThanOrEqual(60);
  });

  it("exercises secondary identifiers and each decision tier", () => {
    const withIdentifiers = golden.screens.filter(
      (s) => s.request.dobYear !== undefined || s.request.country !== undefined,
    );
    expect(withIdentifiers.length).toBeGreaterThanOrEqual(10);
    const decisions = new Set(golden.screens.map((s) => s.result.decision));
    expect([...decisions].sort()).toEqual(["clear", "hit", "review"]);
  });
});

describe("normaliser parity", () => {
  it.each(golden.normaliser.map((v) => [JSON.stringify(v.input), v] as const))(
    "normalises %s like the reference",
    (_label, vector) => {
      expect(normaliseName(vector.input)).toBe(vector.output);
    },
  );

  it("reproduces the stored normalised form of every name in the index", () => {
    const mismatches: string[] = [];
    for (const entry of loadSanctions().entries) {
      for (const name of entry.names) {
        if (normaliseName(name.value) !== name.normalised) mismatches.push(`${entry.id}: ${name.value}`);
      }
    }
    expect(mismatches.slice(0, 10)).toEqual([]);
  });
});

describe("pair score parity", () => {
  it.each(golden.pairs.map((v) => [`${JSON.stringify(v.a)} vs ${JSON.stringify(v.b)}`, v] as const))(
    "scores %s like the reference",
    (_label, vector) => {
      const pair = scoreNamePair(vector.a, vector.b);
      expectClose(pair.jaroWinkler, vector.jaroWinkler, "jaroWinkler");
      expectClose(pair.coverage, vector.coverage, "coverage");
      expectClose(pair.trigram, vector.trigram, "trigram");
      expectClose(blendNameScore(pair, loadSanctions().matcher), vector.nameScore, "nameScore");
    },
  );
});

describe("screen parity", () => {
  it.each(golden.screens.map((v) => [JSON.stringify(v.request), v] as const))(
    "screens %s like the reference",
    (label, vector) => {
      expectSameResult(screenName(vector.request), vector.result, label);
    },
  );
});
