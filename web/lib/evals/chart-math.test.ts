import { describe, expect, it } from "vitest";
import {
  formatGbpCompact,
  formatShareTick,
  interpolateAt,
  linePath,
  markerPath,
  niceDomain,
  spreadLabels,
  thinPoints,
  ticksFor,
} from "./chart-math";

describe("linePath", () => {
  it("maps data points through the scales in order", () => {
    const path = linePath(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0.5 },
        { x: 2, y: 1 },
      ],
      (value) => 10 + value * 50,
      (value) => 100 - value * 100,
    );
    expect(path).toBe("M10,100L60,50L110,0");
  });

  it("returns an empty string for no points", () => {
    expect(linePath([], (v) => v, (v) => v)).toBe("");
  });
});

describe("niceDomain and ticksFor", () => {
  it("rounds the top outward to the next tick and keeps zero in range", () => {
    expect(niceDomain([0.12, 0.37, 0.41])).toEqual([0, 0.45]);
  });

  it("includes negatives for a saving curve that dips below zero", () => {
    const [low, high] = niceDomain([-130, 2400, 5200]);
    expect(low).toBeLessThanOrEqual(-130);
    expect(high).toBeGreaterThanOrEqual(5200);
  });

  it("falls back to a unit range when nothing is finite", () => {
    expect(niceDomain([Number.NaN])).toEqual([0, 1]);
  });

  it("generates clean unit ticks without float noise", () => {
    expect(ticksFor([0, 1], 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });
});

describe("tick formats", () => {
  it("formats shares as whole percentages", () => {
    expect(formatShareTick(0.6)).toBe("60%");
    expect(formatShareTick(0.30000000000000004)).toBe("30%");
  });

  it("keeps one decimal when a tick falls between whole percentages", () => {
    expect(formatShareTick(0.025)).toBe("2.5%");
  });

  it("puts the sign before the currency symbol", () => {
    expect(formatGbpCompact(-1500)).toBe("-£1.5k");
    expect(formatGbpCompact(0)).toBe("£0");
  });
});

describe("thinPoints", () => {
  const points = Array.from({ length: 1001 }, (_, index) => index);

  it("keeps the first and last point and never exceeds the cap", () => {
    const thinned = thinPoints(points, 100);
    expect(thinned).toHaveLength(100);
    expect(thinned[0]).toBe(0);
    expect(thinned[99]).toBe(1000);
  });

  it("leaves short input untouched", () => {
    expect(thinPoints([1, 2, 3], 100)).toEqual([1, 2, 3]);
  });

  it("keeps the points strictly increasing in index", () => {
    const thinned = thinPoints(points, 37);
    for (let index = 1; index < thinned.length; index += 1) expect(thinned[index]).toBeGreaterThan(thinned[index - 1]);
  });
});

describe("interpolateAt", () => {
  const curve = [
    { x: 1, y: 0.1 },
    { x: 0, y: 1 },
    { x: 0.5, y: 0.6 },
  ];

  it("interpolates between points even when they arrive unsorted", () => {
    expect(interpolateAt(curve, 0.25)).toBeCloseTo(0.8, 10);
    expect(interpolateAt(curve, 0.75)).toBeCloseTo(0.35, 10);
  });

  it("returns the point value at an exact x", () => {
    expect(interpolateAt(curve, 0.5)).toBeCloseTo(0.6, 10);
  });

  it("returns null outside the curve or for an empty curve", () => {
    expect(interpolateAt([{ x: 0.2, y: 1 }, { x: 0.6, y: 0.5 }], 0.9)).toBeNull();
    expect(interpolateAt([{ x: 0.2, y: 1 }, { x: 0.6, y: 0.5 }], 0.1)).toBeNull();
    expect(interpolateAt([], 0.5)).toBeNull();
  });

  it("returns the lower end of a vertical step", () => {
    expect(interpolateAt([{ x: 0, y: 1 }, { x: 0.5, y: 0.9 }, { x: 0.5, y: 0.4 }, { x: 1, y: 0.3 }], 0.5)).toBeCloseTo(0.9, 10);
  });
});

describe("spreadLabels", () => {
  it("leaves labels that already have room where they are", () => {
    const placed = spreadLabels(
      [
        { id: "a", target: 20 },
        { id: "b", target: 80 },
      ],
      14,
      0,
      200,
    );
    expect(placed.map((label) => label.y)).toEqual([20, 80]);
  });

  it("pushes colliding labels apart by at least the gap and keeps input order", () => {
    const placed = spreadLabels(
      [
        { id: "c", target: 100 },
        { id: "a", target: 100 },
        { id: "b", target: 101 },
      ],
      14,
      0,
      300,
    );
    expect(placed.map((label) => label.id)).toEqual(["c", "a", "b"]);
    expect(placed.map((label) => label.y)).toEqual([100, 114, 128]);
  });

  it("pulls labels up when the stack would run past the bottom edge", () => {
    const placed = spreadLabels(
      [
        { id: "a", target: 100 },
        { id: "b", target: 100 },
        { id: "c", target: 100 },
      ],
      14,
      0,
      110,
    );
    expect(placed.map((label) => label.y)).toEqual([82, 96, 110]);
  });

  it("pushes labels down when the stack would run past the top edge", () => {
    const placed = spreadLabels(
      [
        { id: "a", target: -5 },
        { id: "b", target: -5 },
      ],
      14,
      0,
      200,
    );
    expect(placed.map((label) => label.y)).toEqual([0, 14]);
  });
});

describe("markerPath", () => {
  it("draws a square centred on the point", () => {
    expect(markerPath("square", 10, 20, 3)).toBe("M7 17h6v6h-6Z");
  });

  it("draws a diamond that is slightly larger so it matches the visual weight of a circle", () => {
    expect(markerPath("diamond", 10, 20, 5)).toBe("M10 14L16 20L10 26L4 20Z");
  });

  it("draws a triangle with its apex up", () => {
    expect(markerPath("triangle", 10, 20, 4)).toBe("M10 16L14 24L6 24Z");
  });

  it("draws a circle as two arcs", () => {
    expect(markerPath("circle", 10, 20, 4)).toBe("M6 20a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z");
  });
});
