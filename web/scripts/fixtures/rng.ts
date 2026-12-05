/** Deterministic helpers for the fixture generator. Everything is synthetic and seeded. */

export const SEED = 20260101;
/** Every timestamp in the fixtures is this constant so output is byte-for-byte reproducible. */
export const FIXED_TIME = "2026-01-01T00:00:00.000Z";
export const FIXED_DATE = "2026-01-01";

export interface Rng {
  next(): number;
  /** Inclusive on both ends. */
  int(min: number, max: number): number;
  range(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
}

/** mulberry32 */
export function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    chance: (probability) => next() < probability,
    pick: (items) => items[Math.floor(next() * items.length)],
  };
}

const DAY_MS = 86_400_000;

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from b to a (a minus b). */
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(a) - Date.parse(b)) / DAY_MS);
}

export function round(value: number, places = 4): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function gbp(value: number): string {
  return Math.round(value).toString();
}

export function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;
}

/** Stable text for output files. */
export function serialise(value: unknown, indent?: number): string {
  return `${JSON.stringify(value, null, indent)}\n`;
}
