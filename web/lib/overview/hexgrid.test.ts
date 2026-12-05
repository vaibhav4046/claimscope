import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Stats19Summary } from "@/lib/contracts/metrics";
import {
  REFERENCE_LATITUDE,
  bucketPaths,
  buildSpatialGrid,
  cellLookup,
  cellWidthKm,
  formatLatitude,
  formatLongitude,
  formatPosition,
  graticule,
  inferHexSpacing,
  layoutHexes,
  project,
  toLonLat,
  toViewBox,
  type HexInput,
  type HexLayout,
} from "./hexgrid";

const COS = Math.cos((REFERENCE_LATITUDE * Math.PI) / 180);
const MARGIN = { top: 8, right: 6, bottom: 20, left: 38 };

/** The same pointy-top axial lattice the data stage writes, so the maths is checked against its own rule. */
function lattice(size: number, radiusCells: number): HexInput[] {
  const hexes: HexInput[] = [];
  for (let q = -radiusCells; q <= radiusCells; q += 1) {
    for (let r = -radiusCells; r <= radiusCells; r += 1) {
      const lon = (size * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r)) / COS - 2;
      const lat = size * 1.5 * r + 54;
      hexes.push({ lon: Number(lon.toFixed(4)), lat: Number(lat.toFixed(4)), count: 1 + ((q * 7 + r * 13) & 63) });
    }
  }
  return hexes;
}

function cornersInside(layout: HexLayout): boolean {
  const { margin, width, height, spacing, radius } = layout;
  return layout.cells.every(
    (cell) =>
      cell.x - spacing / 2 >= margin.left - 1e-6 &&
      cell.x + spacing / 2 <= width - margin.right + 1e-6 &&
      cell.y - radius >= margin.top - 1e-6 &&
      cell.y + radius <= height - margin.bottom + 1e-6,
  );
}

describe("project", () => {
  it("scales longitude by the cosine of the reference latitude and keeps latitude", () => {
    expect(project(0, 51.5)).toEqual({ x: 0, y: 51.5 });
    expect(project(-2, 54.5).x).toBeCloseTo(-2 * COS, 12);
    expect(project(10, 0).x / project(5, 0).x).toBeCloseTo(2, 12);
  });
});

describe("buildSpatialGrid", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 5, y: 5 },
  ];

  it("finds the nearest item within range and ignores the skipped one", () => {
    const grid = buildSpatialGrid(points, 1);
    expect(grid.nearest(0.2, 0.1, 2)).toBe(points[0]);
    expect(grid.nearest(0, 0, 2, points[0])).toBe(points[1]);
  });

  it("returns nothing when no item is in range", () => {
    expect(buildSpatialGrid(points, 1).nearest(3, 3, 0.5)).toBeUndefined();
  });
});

describe("inferHexSpacing", () => {
  it("recovers the lattice spacing from the points alone", () => {
    const size = 0.04;
    const points = lattice(size, 12).map((hex) => project(hex.lon, hex.lat));
    expect(inferHexSpacing(points)).toBeCloseTo(Math.sqrt(3) * size, 3);
  });

  it("is not thrown off by a few isolated cells far from the rest", () => {
    const size = 0.04;
    const points = [...lattice(size, 12), { lon: 8, lat: 60, count: 1 }, { lon: -7, lat: 50, count: 1 }].map((hex) =>
      project(hex.lon, hex.lat),
    );
    expect(inferHexSpacing(points)).toBeCloseTo(Math.sqrt(3) * size, 3);
  });

  it("refuses to guess from fewer than two cells", () => {
    expect(() => inferHexSpacing([{ x: 0, y: 0 }])).toThrow(RangeError);
    expect(() => inferHexSpacing([])).toThrow(RangeError);
  });
});

describe("layoutHexes", () => {
  const hexes = lattice(0.04, 10);
  const layout = layoutHexes(hexes, { width: 300, margin: MARGIN });

  it("keeps every cell, with its corners, inside the viewBox", () => {
    expect(layout.cells).toHaveLength(hexes.length);
    expect(layout.height).toBeGreaterThan(0);
    expect(cornersInside(layout)).toBe(true);
  });

  it("keeps the hexagon regular: width equals the square root of three times the circumradius", () => {
    expect(layout.spacing / layout.radius).toBeCloseTo(Math.sqrt(3), 10);
  });

  it("puts north at the top", () => {
    const north = layout.cells.reduce((best, cell) => (cell.lat > best.lat ? cell : best));
    const south = layout.cells.reduce((best, cell) => (cell.lat < best.lat ? cell : best));
    expect(north.y).toBeLessThan(south.y);
  });

  it("maps to the viewBox and back without drift", () => {
    const point = toViewBox(layout, -1.5, 54.2);
    const back = toLonLat(layout, point.x, point.y);
    expect(back.lon).toBeCloseTo(-1.5, 9);
    expect(back.lat).toBeCloseTo(54.2, 9);
  });

  it("reports a plausible cell width on the ground", () => {
    expect(cellWidthKm(layout)).toBeCloseTo(Math.sqrt(3) * 0.04 * 111.2, 0);
  });
});

describe("bucketPaths", () => {
  const layout = layoutHexes(lattice(0.04, 10), { width: 300, margin: MARGIN });
  const paths = bucketPaths(layout);

  it("draws one path per bucket holding exactly the cells of that bucket", () => {
    expect(paths).toHaveLength(layout.bounds.length);
    paths.forEach((path, bucket) => {
      const drawn = (path.match(/M/g) ?? []).length;
      expect(drawn).toBe(layout.cells.filter((cell) => cell.bucket === bucket).length);
      expect((path.match(/z/g) ?? []).length).toBe(drawn);
    });
  });

  it("uses no more paths than the colour ramp has steps", () => {
    expect(paths.length).toBeLessThanOrEqual(8);
  });
});

describe("cellLookup", () => {
  const layout = layoutHexes(lattice(0.04, 10), { width: 300, margin: MARGIN });
  const find = cellLookup(layout);

  it("returns the cell under the pointer", () => {
    const target = layout.cells[Math.floor(layout.cells.length / 2)];
    expect(find(target.x + layout.spacing * 0.2, target.y - layout.spacing * 0.1)).toBe(target);
  });

  it("returns nothing in open space well away from any cell", () => {
    expect(find(layout.width + 200, layout.height + 200)).toBeUndefined();
  });
});

describe("graticule", () => {
  const layout = layoutHexes(lattice(0.1, 8), { width: 300, margin: MARGIN });
  const { parallels, meridians } = graticule(layout, 1);

  it("places parallels on whole degrees with north above south", () => {
    expect(parallels.length).toBeGreaterThan(1);
    parallels.forEach((line) => expect(line.value % 1).toBe(0));
    for (let index = 1; index < parallels.length; index += 1) {
      expect(parallels[index].position).toBeLessThan(parallels[index - 1].position);
    }
  });

  it("places meridians left to right inside the frame", () => {
    expect(meridians.length).toBeGreaterThan(0);
    for (let index = 1; index < meridians.length; index += 1) {
      expect(meridians[index].position).toBeGreaterThan(meridians[index - 1].position);
    }
    meridians.forEach((line) => {
      expect(line.position).toBeGreaterThanOrEqual(layout.margin.left - 1e-6);
      expect(line.position).toBeLessThanOrEqual(layout.width - layout.margin.right + 1e-6);
    });
  });
});

describe("coordinate labels", () => {
  it("writes hemispheres and keeps whole degrees short", () => {
    expect(formatLatitude(52)).toBe("52°N");
    expect(formatLongitude(-6)).toBe("6°W");
    expect(formatLongitude(0)).toBe("0°");
    expect(formatLongitude(2)).toBe("2°E");
    expect(formatPosition(-0.1639, 51.516)).toBe("51.52°N, 0.16°W");
  });
});

const ARTIFACTS = ["../../tests/fixtures/data/stats19_summary.json", "../../data/stats19_summary.json"].map(
  (relative) => fileURLToPath(new URL(relative, import.meta.url)),
);

describe.each(ARTIFACTS.filter((path) => existsSync(path)))("stats19 summary artifact %s", (path) => {
  const summary = Stats19Summary.parse(JSON.parse(readFileSync(path, "utf8")));
  const layout = layoutHexes(summary.hexes, { width: 300, margin: MARGIN });

  it("lays out with finite coordinates and every cell inside the viewBox", () => {
    expect(layout.cells).toHaveLength(summary.hexes.length);
    expect(Number.isFinite(layout.height)).toBe(true);
    expect(layout.cells.every((cell) => Number.isFinite(cell.x) && Number.isFinite(cell.y))).toBe(true);
    expect(cornersInside(layout)).toBe(true);
  });

  // The small fixture is a plain rectangular grid, not a hexagonal lattice, so the row rule only applies to real data.
  it.skipIf(summary.hexes.length < 1000)("infers the same row step that the rows of the file show", () => {
    const rows = [...new Set(summary.hexes.map((hex) => hex.lat))].sort((a, b) => a - b);
    const steps = rows.slice(1).map((lat, index) => lat - rows[index]);
    const rowStep = Math.min(...steps.filter((step) => step > 1e-3));
    const expected = (layout.spacingDegrees / Math.sqrt(3)) * 1.5;
    expect(Math.abs(rowStep - expected) / expected).toBeLessThan(0.01);
  });

  it("buckets every cell and draws every cell once", () => {
    const paths = bucketPaths(layout);
    const drawn = paths.reduce((sum, path) => sum + (path.match(/M/g) ?? []).length, 0);
    expect(drawn).toBe(summary.hexes.length);
    expect(layout.cells.every((cell) => cell.bucket >= 0 && cell.bucket < layout.bounds.length)).toBe(true);
  });

  it("finds the densest cell from a pointer placed on it", () => {
    const densest = layout.cells.reduce((best, cell) => (cell.count > best.count ? cell : best));
    expect(cellLookup(layout)(densest.x, densest.y)).toBe(densest);
  });
});
