import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";
import { formatCompact } from "@/lib/format";

/** Pure geometry for the Evals charts, kept apart from React so it can be tested in node. */

export interface Point {
  x: number;
  y: number;
}

export type MarkerShape = "circle" | "square" | "triangle" | "diamond";

/** Two decimals keep path strings short and identical on every platform. */
function round2(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** SVG path through the points in the order given, mapped through the two scale functions. */
export function linePath(
  points: readonly Point[],
  x: (value: number) => number,
  y: (value: number) => number,
): string {
  const build = line<Point>()
    .x((point) => x(point.x))
    .y((point) => y(point.y));
  return build(points) ?? "";
}

/** Axis range that is rounded outward to tick-friendly ends and, by default, always holds zero. */
export function niceDomain(values: readonly number[], includeZero = true): [number, number] {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return [0, 1];
  let low = Math.min(...finite);
  let high = Math.max(...finite);
  if (includeZero) {
    low = Math.min(low, 0);
    high = Math.max(high, 0);
  }
  if (low === high) high = low + 1;
  const [niceLow, niceHigh] = scaleLinear().domain([low, high]).nice().domain();
  return [niceLow, niceHigh];
}

/** Tick values for a domain. d3 can return 0.6000000000000001, so they are cleaned to 12 digits. */
export function ticksFor(domain: readonly [number, number], count = 5): number[] {
  return scaleLinear()
    .domain([...domain])
    .ticks(count)
    .map((tick) => Number(tick.toPrecision(12)));
}

/** Share in [0, 1] as a percentage tick label, with a decimal only when the tick needs one. */
export function formatShareTick(value: number): string {
  const percent = Number((value * 100).toPrecision(10));
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}

/** Compact pound label for an axis, with the sign in front of the currency symbol. */
export function formatGbpCompact(value: number): string {
  return `${value < 0 ? "-" : ""}£${formatCompact(Math.abs(value))}`;
}

/**
 * Keeps the first and last point and spaces the rest evenly by index, so a curve with thousands of
 * points draws as at most `max` without changing its shape visibly.
 */
export function thinPoints<T>(points: readonly T[], max: number): T[] {
  const cap = Math.max(2, Math.floor(max));
  if (points.length <= cap) return [...points];
  const step = (points.length - 1) / (cap - 1);
  return Array.from({ length: cap }, (_, index) => points[Math.round(index * step)]);
}

/**
 * Value of a piecewise-linear curve at x, or null when x lies outside the curve. Points may arrive
 * in any order. At a vertical step the lower end of the step is returned.
 */
export function interpolateAt(points: readonly Point[], x: number): number | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (x < sorted[0].x || x > sorted[sorted.length - 1].x) return null;
  for (let index = 1; index < sorted.length; index += 1) {
    const from = sorted[index - 1];
    const to = sorted[index];
    if (x > to.x) continue;
    if (to.x === from.x) return Math.min(from.y, to.y);
    return from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x);
  }
  return sorted[sorted.length - 1].y;
}

export interface LabelSlot {
  id: string;
  /** Where the label would sit if nothing else were there. */
  target: number;
}

export interface PlacedLabel extends LabelSlot {
  y: number;
}

/**
 * Moves direct labels apart so none overlaps, keeping their order and staying inside [low, high].
 * Labels are pushed down first, then pulled back up from the bottom edge if they overflow.
 * ponytail: assumes the labels fit between low and high; with too little room they overflow high.
 */
export function spreadLabels(slots: readonly LabelSlot[], minGap: number, low: number, high: number): PlacedLabel[] {
  const order = slots
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => a.slot.target - b.slot.target || a.index - b.index);
  const ys = order.map(({ slot }) => slot.target);
  const pushDown = () => {
    for (let index = 1; index < ys.length; index += 1) ys[index] = Math.max(ys[index], ys[index - 1] + minGap);
  };
  pushDown();
  const last = ys.length - 1;
  if (last >= 0 && ys[last] > high) {
    ys[last] = high;
    for (let index = last - 1; index >= 0; index -= 1) ys[index] = Math.min(ys[index], ys[index + 1] - minGap);
  }
  if (ys.length > 0 && ys[0] < low) {
    ys[0] = low;
    pushDown();
  }
  const placed = new Array<PlacedLabel>(slots.length);
  order.forEach(({ slot, index }, position) => {
    placed[index] = { ...slot, y: ys[position] };
  });
  return placed;
}

/** One closed path per marker so every shape is the same kind of element. */
export function markerPath(shape: MarkerShape, cx: number, cy: number, radius: number): string {
  const r = radius;
  switch (shape) {
    case "circle":
      return `M${round2(cx - r)} ${round2(cy)}a${round2(r)} ${round2(r)} 0 1 0 ${round2(2 * r)} 0a${round2(r)} ${round2(r)} 0 1 0 ${round2(-2 * r)} 0Z`;
    case "square":
      return `M${round2(cx - r)} ${round2(cy - r)}h${round2(2 * r)}v${round2(2 * r)}h${round2(-2 * r)}Z`;
    case "triangle":
      return `M${round2(cx)} ${round2(cy - r)}L${round2(cx + r)} ${round2(cy + r)}L${round2(cx - r)} ${round2(cy + r)}Z`;
    case "diamond": {
      const d = r * 1.2;
      return `M${round2(cx)} ${round2(cy - d)}L${round2(cx + d)} ${round2(cy)}L${round2(cx)} ${round2(cy + d)}L${round2(cx - d)} ${round2(cy)}Z`;
    }
  }
}
