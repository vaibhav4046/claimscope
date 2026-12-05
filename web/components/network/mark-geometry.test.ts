import { describe, expect, it } from "vitest";
import { NODE_KINDS } from "@/lib/contracts/common";
import { markPoints, SHAPE_OF_KIND, type MarkShape } from "./mark-geometry";

function parse(points: string): [number, number][] {
  return points.split(" ").map((pair) => {
    const [x, y] = pair.split(",").map(Number);
    return [x, y];
  });
}

describe("SHAPE_OF_KIND", () => {
  it("gives every node kind a different shape, so kind never depends on colour", () => {
    const shapes = NODE_KINDS.map((kind) => SHAPE_OF_KIND[kind]);
    expect(new Set(shapes).size).toBe(NODE_KINDS.length);
  });
});

describe("markPoints", () => {
  const polygons: [MarkShape, number][] = [
    ["square", 4],
    ["triangle", 3],
    ["diamond", 4],
    ["hexagon", 6],
    ["pentagon", 5],
    ["plus", 12],
    ["saltire", 12],
  ];

  it.each(polygons)("draws %s with %i finite vertices that stay near the nominal radius", (shape, count) => {
    const points = parse(markPoints(shape, 8) ?? "");
    expect(points).toHaveLength(count);
    for (const [x, y] of points) {
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(8 * 1.6);
      expect(Math.hypot(x, y)).toBeGreaterThan(2);
    }
  });

  it("returns null for the two circular shapes", () => {
    expect(markPoints("disc", 8)).toBeNull();
    expect(markPoints("ring", 8)).toBeNull();
  });

  it("scales with the radius", () => {
    const small = Math.max(...parse(markPoints("hexagon", 4) ?? "").map(([x]) => Math.abs(x)));
    const large = Math.max(...parse(markPoints("hexagon", 8) ?? "").map(([x]) => Math.abs(x)));
    expect(large).toBeCloseTo(small * 2, 1);
  });

  it("turns the plus a quarter turn to make the saltire", () => {
    expect(markPoints("plus", 8)).not.toBe(markPoints("saltire", 8));
  });
});
