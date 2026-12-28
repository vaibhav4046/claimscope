import { describe, expect, it } from "vitest";
import type { InvestigationReport } from "@/lib/contracts";
import { mutations } from "@/lib/quality/faithfulness";
import { brokenFloors, valueAt, type QualityReport } from "@/lib/quality/report";
import { isHeldOut } from "@/lib/quality/retrieval";
import { estimate, hitAt, ndcgAt, reciprocalRank } from "@/lib/quality/stats";

const gold = new Set(["b", "d"]);

describe("ranking metrics", () => {
  it("scores the first gold chunk and the discounted gain", () => {
    const ranked = ["a", "b", "c", "d"];
    expect(reciprocalRank(ranked, gold)).toBe(0.5);
    expect(hitAt(ranked, gold, 1)).toBe(0);
    expect(hitAt(ranked, gold, 2)).toBe(1);
    const dcg = 1 / Math.log2(3) + 1 / Math.log2(5);
    const ideal = 1 + 1 / Math.log2(3);
    expect(ndcgAt(ranked, gold, 5)).toBeCloseTo(dcg / ideal, 12);
  });

  it("is zero when nothing gold is ranked", () => {
    expect(reciprocalRank(["a"], gold)).toBe(0);
    expect(ndcgAt([], gold, 5)).toBe(0);
  });
});

describe("estimates", () => {
  it("weights cases and brackets the value, the same way every run", () => {
    const samples = [
      { value: 1, weight: 3 },
      { value: 0, weight: 1 },
    ];
    const first = estimate(samples);
    expect(first.value).toBe(0.75);
    expect(first.low).toBeLessThanOrEqual(first.value);
    expect(first.high).toBeGreaterThanOrEqual(first.value);
    expect(estimate(samples)).toEqual(first);
    expect(estimate([])).toEqual({ value: 0, low: 0, high: 0, n: 0 });
  });
});

describe("the held-out split", () => {
  it("matches the pipeline rule: a trailing number divisible by 3", () => {
    expect(["p03", "s06", "o21"].every(isHeldOut)).toBe(true);
    expect(["p01", "k02", "i100"].some(isHeldOut)).toBe(false);
    expect(() => isHeldOut("abc")).toThrow();
  });
});

describe("floors", () => {
  const report = { feedback: { cases: 2, satisfied: 1 } } as unknown as QualityReport;

  it("reports a metric under its floor or over its ceiling, and nothing else", () => {
    expect(brokenFloors(report, { min: { "feedback.satisfied": 1 }, max: { "feedback.cases": 2 } })).toEqual([]);
    expect(brokenFloors(report, { min: { "feedback.satisfied": 2 }, max: { "feedback.cases": 1 } })).toHaveLength(2);
  });

  it("refuses a floor that names no metric, so a typo cannot pass silently", () => {
    expect(() => valueAt(report, "feedback.missing")).toThrow();
    expect(() => brokenFloors(report, { min: { nothing: 0 }, max: {} })).toThrow();
  });
});

describe("the invented-statute attack", () => {
  const chunk = (id: string) => ({ id, citation: `Citation ${id}`, url: `https://example.test/${id}` });
  const lookup = (id: string) => chunk(id) as unknown as ReturnType<Parameters<typeof mutations>[0]>;
  const cite = (id: string) => ({ chunkId: id, citation: `Citation ${id}`, url: `https://example.test/${id}`, why: "Returned by the search." });
  const attack = (cited: string[]) => mutations(lookup).law_invented!({ lawCitations: cited.map(cite) } as unknown as InvestigationReport);

  it("attacks every report, including one that already cites the usual planted statute", () => {
    for (const cited of [[], ["ukpga-2006-35:s.2"]]) {
      const added = attack(cited)!.lawCitations.slice(cited.length);
      expect(added).toHaveLength(1);
      expect(cited).not.toContain(added[0]!.chunkId);
    }
  });
});
