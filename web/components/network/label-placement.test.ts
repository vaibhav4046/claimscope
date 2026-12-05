import { describe, expect, it } from "vitest";
import { boxesOverlap, chooseVisible, textWidth, type Box } from "./label-placement";

const BOUNDS: Box = { x: 0, y: 0, w: 200, h: 100 };

describe("boxesOverlap", () => {
  it("detects overlap and respects the gap", () => {
    const a: Box = { x: 0, y: 0, w: 10, h: 10 };
    expect(boxesOverlap(a, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
    expect(boxesOverlap(a, { x: 20, y: 0, w: 10, h: 10 })).toBe(false);
    expect(boxesOverlap(a, { x: 11, y: 0, w: 10, h: 10 }, 0)).toBe(false);
    expect(boxesOverlap(a, { x: 11, y: 0, w: 10, h: 10 }, 2)).toBe(true);
  });
});

describe("textWidth", () => {
  it("grows with length and font size", () => {
    expect(textWidth("abcd", 10)).toBeGreaterThan(textWidth("ab", 10));
    expect(textWidth("abcd", 20)).toBeGreaterThan(textWidth("abcd", 10));
  });
});

describe("chooseVisible", () => {
  it("keeps the first of two overlapping labels and drops the second", () => {
    const visible = chooseVisible(
      [
        { id: "first", box: { x: 10, y: 10, w: 40, h: 12 }, touches: [] },
        { id: "second", box: { x: 30, y: 14, w: 40, h: 12 }, touches: [] },
        { id: "clear", box: { x: 100, y: 60, w: 40, h: 12 }, touches: [] },
      ],
      [],
      BOUNDS,
    );
    expect([...visible]).toEqual(["first", "clear"]);
  });

  it("drops labels that leave the canvas", () => {
    const visible = chooseVisible([{ id: "edge", box: { x: 190, y: 10, w: 40, h: 12 }, touches: [] }], [], BOUNDS);
    expect(visible.size).toBe(0);
  });

  it("drops a label that covers a node mark unless it is allowed to touch that node", () => {
    const obstacles = [{ id: "n1", box: { x: 20, y: 20, w: 10, h: 10 } }];
    const label = { id: "l", box: { x: 18, y: 18, w: 30, h: 12 } };
    expect(chooseVisible([{ ...label, touches: [] }], obstacles, BOUNDS).size).toBe(0);
    expect(chooseVisible([{ ...label, touches: ["n1"] }], obstacles, BOUNDS).size).toBe(1);
  });

  it("never returns two visible labels that overlap", () => {
    const candidates = Array.from({ length: 40 }, (_, i) => ({
      id: `l${i}`,
      box: { x: (i * 7) % 150, y: (i * 11) % 80, w: 40, h: 12 },
      touches: [],
    }));
    const visible = chooseVisible(candidates, [], BOUNDS);
    const boxes = candidates.filter((c) => visible.has(c.id)).map((c) => c.box);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        expect(boxesOverlap(boxes[i], boxes[j])).toBe(false);
      }
    }
  });
});
