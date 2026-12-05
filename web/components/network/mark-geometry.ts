import type { NodeKind } from "@/lib/contracts/common";

/**
 * One shape per node kind, so a kind is never told apart by colour alone. Claims are discs,
 * claimants rings, and each shared item has its own polygon. Repairer and solicitor are small
 * solid marks (plus and saltire) because they only ever support a ring.
 */
export type MarkShape = "disc" | "ring" | "square" | "triangle" | "diamond" | "hexagon" | "pentagon" | "plus" | "saltire";

export const SHAPE_OF_KIND: Record<NodeKind, MarkShape> = {
  claim: "disc",
  claimant: "ring",
  address: "square",
  phone: "triangle",
  email: "diamond",
  bank: "hexagon",
  vehicle: "pentagon",
  repairer: "plus",
  solicitor: "saltire",
};

export const SHAPE_NAME: Record<MarkShape, string> = {
  disc: "filled circle",
  ring: "open ring",
  square: "square",
  triangle: "triangle",
  diamond: "diamond",
  hexagon: "hexagon",
  pentagon: "pentagon",
  plus: "plus",
  saltire: "cross",
};

type Point = readonly [number, number];

function toPoints(points: readonly Point[]): string {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
}

function regularPolygon(sides: number, radius: number, rotation: number): Point[] {
  return Array.from({ length: sides }, (_, i) => {
    const angle = rotation + (i * 2 * Math.PI) / sides;
    return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
  });
}

/** A plus sign as one 12-point outline, optionally turned by `rotation` radians. */
function cross(radius: number, rotation: number): Point[] {
  const arm = radius * 0.34;
  const outline: Point[] = [
    [-arm, -radius],
    [arm, -radius],
    [arm, -arm],
    [radius, -arm],
    [radius, arm],
    [arm, arm],
    [arm, radius],
    [-arm, radius],
    [-arm, arm],
    [-radius, arm],
    [-radius, -arm],
    [-arm, -arm],
  ];
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return outline.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as const);
}

/**
 * SVG polygon points centred on (0, 0) for a shape of nominal radius `radius`, or null for the two
 * circular shapes, which are drawn as <circle>. Shapes are sized so they carry similar visual weight.
 */
export function markPoints(shape: MarkShape, radius: number): string | null {
  switch (shape) {
    case "disc":
    case "ring":
      return null;
    case "square":
      return toPoints(regularPolygon(4, radius * 1.25, Math.PI / 4));
    case "triangle":
      return toPoints(regularPolygon(3, radius * 1.3, -Math.PI / 2));
    case "diamond":
      return toPoints(regularPolygon(4, radius * 1.35, 0));
    case "hexagon":
      return toPoints(regularPolygon(6, radius * 1.15, 0));
    case "pentagon":
      return toPoints(regularPolygon(5, radius * 1.2, -Math.PI / 2));
    case "plus":
      return toPoints(cross(radius * 1.1, 0));
    case "saltire":
      return toPoints(cross(radius * 1.1, Math.PI / 4));
  }
}
