/**
 * Colour buckets and summary maths for the density charts (hex map and heat grid).
 * Importers: components/charts/HexMap.tsx, components/charts/HeatGrid.tsx, components/overview/*.
 * Schema: Stats19Summary in lib/contracts/metrics.ts. Pure functions, tested in density.test.ts.
 */

/**
 * Collision counts per cell are heavy tailed: half of the cells hold 16 or fewer while the densest
 * holds thousands. Equal-width sqrt steps would put nine cells in ten into two colours, so the
 * buckets are quantile steps, uneven on purpose: the top steps isolate the few cells that carry a
 * large share, and the bottom steps still separate sparse rural cells from towns.
 */
export const DENSITY_FRACTIONS = [0, 0.2, 0.4, 0.6, 0.75, 0.87, 0.95, 0.99] as const;

/** Share of the data colour in the palest step. Higher would fake density on empty-looking land. */
const RAMP_FLOOR_PERCENT = 22;

/**
 * Lower bound (in collisions) of each bucket. Counts are integers and many cells tie at the bottom,
 * so a quantile that does not exceed the previous bound is dropped and fewer buckets come back.
 */
export function densityBounds(counts: readonly number[], fractions: readonly number[] = DENSITY_FRACTIONS): number[] {
  if (counts.length === 0) return [];
  const sorted = [...counts].sort((a, b) => a - b);
  const bounds: number[] = [];
  for (const fraction of fractions) {
    const index = Math.min(sorted.length - 1, Math.floor(fraction * sorted.length));
    const value = sorted[index];
    if (bounds.length === 0 || value > bounds[bounds.length - 1]) bounds.push(value);
  }
  return bounds;
}

/** Index of the highest bound that does not exceed the count. Counts below the first bound use 0. */
export function bucketOf(count: number, bounds: readonly number[]): number {
  let bucket = 0;
  for (let index = 1; index < bounds.length; index += 1) {
    if (count >= bounds[index]) bucket = index;
  }
  return bucket;
}

export interface BucketRange {
  readonly from: number;
  readonly to: number;
}

/** Inclusive collision range covered by each bucket, for the legend. */
export function bucketRanges(bounds: readonly number[], max: number): BucketRange[] {
  return bounds.map((from, index) => ({
    from,
    to: index + 1 < bounds.length ? bounds[index + 1] - 1 : Math.max(from, max),
  }));
}

/**
 * Sequential ramp from the second paper layer to the data colour. It mixes design tokens, so both
 * themes work without a second palette, and it never touches the signal colour: red means risk.
 */
export function rampColor(step: number, steps: number): string {
  const last = Math.max(1, steps - 1);
  const clamped = Math.min(last, Math.max(0, step));
  const percent = RAMP_FLOOR_PERCENT + ((100 - RAMP_FLOOR_PERCENT) * clamped) / last;
  return `color-mix(in oklab, var(--data) ${percent.toFixed(1)}%, var(--paper-2))`;
}

/** Equal-width step of a value between 0 and max, for the heat grid where linear reading is honest. */
export function linearStep(value: number, max: number, steps: number): number {
  if (max <= 0) return 0;
  return Math.min(steps - 1, Math.floor((value / max) * steps));
}

/** Share of all collisions held by the densest fraction of cells. */
export function topCellShare(counts: readonly number[], fraction: number): number {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0 || counts.length === 0) return 0;
  const take = Math.max(1, Math.ceil(counts.length * fraction));
  const densest = [...counts].sort((a, b) => b - a).slice(0, take);
  return densest.reduce((sum, count) => sum + count, 0) / total;
}

export function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
