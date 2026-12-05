/**
 * Geometry for the hex density map: projection, hex spacing inference, layout, SVG paths, lookup.
 * Importers: components/charts/HexMap.tsx. Input: Stats19Summary["hexes"] (lib/contracts/metrics.ts),
 * which the data stage binned as pointy-top hexagons on a longitude-corrected plane.
 * Pure functions, tested in hexgrid.test.ts.
 */
import { bucketOf, densityBounds, medianOf } from "./density";

/** Same reference latitude the data stage used when it binned the collisions. */
export const REFERENCE_LATITUDE = 54.5;
const COS_REFERENCE = Math.cos((REFERENCE_LATITUDE * Math.PI) / 180);
const KM_PER_DEGREE_LATITUDE = 111.2;
/** A pointer this many cell widths from a recorded cell still snaps to it: cells are only a few pixels wide. */
const SNAP_CELL_WIDTHS = 1.25;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface HexInput {
  readonly lon: number;
  readonly lat: number;
  readonly count: number;
}

/**
 * Equirectangular projection corrected by cos(54.5 degrees), so a degree of longitude and a degree
 * of latitude have the same length near the middle of Great Britain. North is +y here; the layout
 * flips it for SVG.
 */
export function project(lon: number, lat: number): Point {
  return { x: lon * COS_REFERENCE, y: lat };
}

export interface SpatialGrid<T extends Point> {
  /** Nearest item within maxDistance of (x, y), ignoring `skip`. */
  nearest(x: number, y: number, maxDistance: number, skip?: T): T | undefined;
}

/** Hash grid: a lookup scans a few buckets instead of every item. */
export function buildSpatialGrid<T extends Point>(items: readonly T[], cellSize: number): SpatialGrid<T> {
  const buckets = new Map<string, T[]>();
  const keyOf = (ix: number, iy: number): string => `${ix},${iy}`;
  for (const item of items) {
    const key = keyOf(Math.floor(item.x / cellSize), Math.floor(item.y / cellSize));
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  return {
    nearest(x, y, maxDistance, skip) {
      const reach = Math.ceil(maxDistance / cellSize);
      const cx = Math.floor(x / cellSize);
      const cy = Math.floor(y / cellSize);
      let best: T | undefined;
      let bestSquared = maxDistance * maxDistance;
      for (let ix = cx - reach; ix <= cx + reach; ix += 1) {
        for (let iy = cy - reach; iy <= cy + reach; iy += 1) {
          for (const item of buckets.get(keyOf(ix, iy)) ?? []) {
            if (item === skip) continue;
            const squared = (item.x - x) ** 2 + (item.y - y) ** 2;
            if (squared <= bestSquared) {
              best = item;
              bestSquared = squared;
            }
          }
        }
      }
      return best;
    },
  };
}

interface Extent {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

function extentOf(points: readonly Point[]): Extent {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, maxX, minY, maxY };
}

/** Search radius that is safely larger than the true spacing, however sparse the bounding box. */
function searchRadius(points: readonly Point[]): number {
  const { minX, maxX, minY, maxY } = extentOf(points);
  const width = maxX - minX;
  const height = maxY - minY;
  const byArea = 2 * Math.sqrt((width * height) / points.length);
  const byExtent = (2 * Math.max(width, height)) / points.length;
  return Math.max(byArea, byExtent, Number.EPSILON);
}

/**
 * Centre-to-centre spacing of the hex lattice, read from the data instead of trusted from the
 * stage that wrote it. On a regular hexagonal lattice every cell has six neighbours at the same
 * distance, so the median nearest-neighbour distance is the spacing. Cells on the coast or far
 * out at sea sit further from their neighbour, but they are a minority, which the median ignores.
 * Coordinates are rounded to four decimals in the file, which moves the estimate by about 0.2%.
 */
export function inferHexSpacing(points: readonly Point[]): number {
  if (points.length < 2) throw new RangeError("At least two hexes are needed to infer the spacing");
  const radius = searchRadius(points);
  const grid = buildSpatialGrid(points, radius);
  const distances: number[] = [];
  for (const point of points) {
    const other = grid.nearest(point.x, point.y, radius, point);
    const distance = other ? Math.hypot(other.x - point.x, other.y - point.y) : 0;
    if (distance > 0) distances.push(distance);
  }
  if (distances.length === 0) throw new RangeError("No hex has a distinct neighbour to measure the spacing from");
  return medianOf(distances);
}

export interface Margin {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface LayoutOptions {
  /** Width of the SVG viewBox, in the units the paths are drawn in. */
  readonly width: number;
  /** Room kept free around the map for axis labels. */
  readonly margin: Margin;
}

export interface HexCell extends Point {
  readonly lon: number;
  readonly lat: number;
  readonly count: number;
  readonly bucket: number;
}

export interface HexLayout {
  readonly width: number;
  readonly height: number;
  readonly margin: Margin;
  /** viewBox units per projected degree. */
  readonly scale: number;
  /** Centre-to-centre distance in viewBox units, which is also the flat-to-flat width of a cell. */
  readonly spacing: number;
  /** Circumradius of a cell in viewBox units. */
  readonly radius: number;
  /** Centre-to-centre distance in degrees of latitude. */
  readonly spacingDegrees: number;
  /** Projected x and y of the frame's top-left corner. */
  readonly originX: number;
  readonly originY: number;
  readonly bounds: readonly number[];
  readonly maxCount: number;
  readonly cells: readonly HexCell[];
}

/** Fit the hexes into a viewBox of the given width. The height follows from the map's own shape. */
export function layoutHexes(hexes: readonly HexInput[], { width, margin }: LayoutOptions): HexLayout {
  const projected = hexes.map((hex) => ({ ...project(hex.lon, hex.lat), hex }));
  const spacingDegrees = inferHexSpacing(projected);
  const radiusDegrees = spacingDegrees / Math.sqrt(3);
  const { minX, maxX, minY, maxY } = extentOf(projected);
  const originX = minX - spacingDegrees / 2;
  const originY = maxY + radiusDegrees;
  const scale = (width - margin.left - margin.right) / (maxX - minX + spacingDegrees);
  const frameHeight = (originY - (minY - radiusDegrees)) * scale;
  const bounds = densityBounds(hexes.map((hex) => hex.count));
  const cells = projected.map(({ x, y, hex }) => ({
    x: margin.left + (x - originX) * scale,
    y: margin.top + (originY - y) * scale,
    lon: hex.lon,
    lat: hex.lat,
    count: hex.count,
    bucket: bucketOf(hex.count, bounds),
  }));
  return {
    width,
    height: margin.top + frameHeight + margin.bottom,
    margin,
    scale,
    spacing: spacingDegrees * scale,
    radius: radiusDegrees * scale,
    spacingDegrees,
    originX,
    originY,
    bounds,
    maxCount: hexes.reduce((max, hex) => Math.max(max, hex.count), 0),
    cells,
  };
}

/** Where a longitude and latitude fall in the viewBox. */
export function toViewBox(layout: HexLayout, lon: number, lat: number): Point {
  const planar = project(lon, lat);
  return {
    x: layout.margin.left + (planar.x - layout.originX) * layout.scale,
    y: layout.margin.top + (layout.originY - planar.y) * layout.scale,
  };
}

/** Inverse of toViewBox, used to turn a pointer position into an approximate place. */
export function toLonLat(layout: HexLayout, x: number, y: number): { lon: number; lat: number } {
  const planarX = layout.originX + (x - layout.margin.left) / layout.scale;
  const planarY = layout.originY - (y - layout.margin.top) / layout.scale;
  return { lon: planarX / COS_REFERENCE, lat: planarY };
}

/** Width of one cell on the ground, flat edge to flat edge. */
export function cellWidthKm(layout: HexLayout): number {
  return layout.spacingDegrees * KM_PER_DEGREE_LATITUDE;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Relative strokes that close a pointy-top hexagon once the pen is on its top vertex. */
function hexStrokes(spacing: number, radius: number): string {
  const half = round2(spacing / 2);
  const quarter = round2(radius / 2);
  const side = round2(radius);
  return `l${half},${quarter}v${side}l${-half},${quarter}l${-half},${-quarter}v${-side}z`;
}

/**
 * One path string per colour bucket. A few paths instead of thousands of elements keeps the DOM
 * small; the repeated strokes compress well over the wire.
 */
export function bucketPaths(layout: HexLayout): string[] {
  const strokes = hexStrokes(layout.spacing, layout.radius);
  const pieces: string[][] = layout.bounds.map(() => []);
  for (const cell of layout.cells) {
    pieces[cell.bucket].push(`M${round1(cell.x)},${round1(cell.y - layout.radius)}${strokes}`);
  }
  return pieces.map((piece) => piece.join(""));
}

/** Outline of one cell, drawn on top as the pointer highlight. */
export function cellOutline(layout: HexLayout, cell: HexCell): string {
  return `M${round1(cell.x)},${round1(cell.y - layout.radius)}${hexStrokes(layout.spacing, layout.radius)}`;
}

/** Spatial lookup from a viewBox position to the recorded cell under or next to it. */
export function cellLookup(layout: HexLayout): (x: number, y: number) => HexCell | undefined {
  const grid = buildSpatialGrid(layout.cells, layout.spacing);
  const reach = layout.spacing * SNAP_CELL_WIDTHS;
  return (x, y) => grid.nearest(x, y, reach);
}

export interface GraticuleLine {
  /** Degrees. */
  readonly value: number;
  /** Position in the viewBox: y for parallels, x for meridians. */
  readonly position: number;
}

/** Parallels and meridians every `step` degrees across the framed area. */
export function graticule(layout: HexLayout, step = 2): { parallels: GraticuleLine[]; meridians: GraticuleLine[] } {
  const frameWidth = layout.width - layout.margin.left - layout.margin.right;
  const frameHeight = layout.height - layout.margin.top - layout.margin.bottom;
  const north = layout.originY;
  const south = layout.originY - frameHeight / layout.scale;
  const west = layout.originX / COS_REFERENCE;
  const east = (layout.originX + frameWidth / layout.scale) / COS_REFERENCE;
  const parallels: GraticuleLine[] = [];
  const meridians: GraticuleLine[] = [];
  for (let lat = Math.ceil(south / step) * step; lat <= north; lat += step) {
    parallels.push({ value: lat, position: toViewBox(layout, west, lat).y });
  }
  for (let lon = Math.ceil(west / step) * step; lon <= east; lon += step) {
    meridians.push({ value: lon, position: toViewBox(layout, lon, south).x });
  }
  return { parallels, meridians };
}

export function formatLatitude(lat: number): string {
  return `${Math.abs(lat).toFixed(lat % 1 === 0 ? 0 : 2)}°${lat < 0 ? "S" : "N"}`;
}

export function formatLongitude(lon: number): string {
  if (lon === 0) return "0°";
  return `${Math.abs(lon).toFixed(lon % 1 === 0 ? 0 : 2)}°${lon < 0 ? "W" : "E"}`;
}

/** "51.52°N, 0.16°W" for the pointer readout. */
export function formatPosition(lon: number, lat: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(2)}°${lon < 0 ? "W" : "E"}`;
}
