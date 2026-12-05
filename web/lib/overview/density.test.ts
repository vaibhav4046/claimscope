import { describe, expect, it } from "vitest";
import { bucketOf, bucketRanges, densityBounds, linearStep, medianOf, rampColor, topCellShare } from "./density";

describe("densityBounds", () => {
  it("starts at the smallest count and rises strictly", () => {
    const counts = [1, 1, 1, 2, 3, 4, 6, 9, 15, 40, 120, 900];
    const bounds = densityBounds(counts);
    expect(bounds[0]).toBe(1);
    for (let index = 1; index < bounds.length; index += 1) {
      expect(bounds[index]).toBeGreaterThan(bounds[index - 1]);
    }
  });

  it("returns one bucket when every cell ties, and none for no cells", () => {
    expect(densityBounds([1, 1, 1, 1])).toEqual([1]);
    expect(densityBounds([])).toEqual([]);
  });

  it("places the top bound inside the densest cells", () => {
    const counts = Array.from({ length: 1000 }, (_, index) => index + 1);
    const bounds = densityBounds(counts);
    expect(bounds[bounds.length - 1]).toBe(991);
  });
});

describe("bucketOf", () => {
  const bounds = [1, 4, 11, 50];

  it("puts a count in the highest bucket whose bound it reaches", () => {
    expect(bucketOf(1, bounds)).toBe(0);
    expect(bucketOf(3, bounds)).toBe(0);
    expect(bucketOf(4, bounds)).toBe(1);
    expect(bucketOf(49, bounds)).toBe(2);
    expect(bucketOf(50, bounds)).toBe(3);
    expect(bucketOf(7569, bounds)).toBe(3);
  });

  it("keeps counts below the first bound in the first bucket", () => {
    expect(bucketOf(0, bounds)).toBe(0);
  });
});

describe("bucketRanges", () => {
  it("covers every count once, with the last range ending at the maximum", () => {
    const ranges = bucketRanges([1, 4, 11, 50], 7569);
    expect(ranges).toEqual([
      { from: 1, to: 3 },
      { from: 4, to: 10 },
      { from: 11, to: 49 },
      { from: 50, to: 7569 },
    ]);
  });
});

describe("rampColor", () => {
  it("mixes the data token into the second paper layer and grows with the step", () => {
    const pale = rampColor(0, 8);
    const dense = rampColor(7, 8);
    expect(pale).toBe("color-mix(in oklab, var(--data) 22.0%, var(--paper-2))");
    expect(dense).toBe("color-mix(in oklab, var(--data) 100.0%, var(--paper-2))");
    const percents = Array.from({ length: 8 }, (_, step) => Number(/ ([\d.]+)%/.exec(rampColor(step, 8))?.[1]));
    expect([...percents].sort((a, b) => a - b)).toEqual(percents);
  });

  it("never uses the signal colour and survives a single step", () => {
    expect(rampColor(0, 1)).not.toContain("NaN");
    expect(rampColor(3, 8)).not.toContain("signal");
  });
});

describe("linearStep", () => {
  it("maps zero to the first step and the maximum to the last", () => {
    expect(linearStep(0, 5870, 8)).toBe(0);
    expect(linearStep(5870, 5870, 8)).toBe(7);
    expect(linearStep(2935, 5870, 8)).toBe(4);
    expect(linearStep(10, 0, 8)).toBe(0);
  });
});

describe("topCellShare", () => {
  it("measures how much the densest cells hold", () => {
    const counts = [900, ...Array.from({ length: 99 }, () => 1)];
    expect(topCellShare(counts, 0.01)).toBeCloseTo(900 / 999, 6);
    expect(topCellShare([], 0.01)).toBe(0);
  });
});

describe("medianOf", () => {
  it("handles odd, even and empty input", () => {
    expect(medianOf([5, 1, 3])).toBe(3);
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
    expect(medianOf([])).toBe(0);
  });
});
