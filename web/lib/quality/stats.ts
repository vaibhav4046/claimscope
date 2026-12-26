/**
 * Metric functions for the eval gate. Rates are reported with a 95% percentile bootstrap interval
 * over the cases, with a fixed seed, so a rerun on the same outputs gives the same numbers.
 */

export interface Estimate {
  readonly value: number;
  readonly low: number;
  readonly high: number;
  /** Cases the value is computed over. */
  readonly n: number;
}

export interface Sample {
  readonly value: number;
  readonly weight?: number;
}

const RESAMPLES = 2000;

/** Small seeded generator (mulberry32): reproducible intervals without a dependency. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weightedMean(samples: readonly Sample[]): number {
  let total = 0;
  let sum = 0;
  for (const s of samples) {
    const w = s.weight ?? 1;
    total += w;
    sum += w * s.value;
  }
  return total === 0 ? 0 : sum / total;
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export function estimate(samples: readonly Sample[], seed = 20260101): Estimate {
  const n = samples.length;
  const value = weightedMean(samples);
  if (n === 0) return { value: 0, low: 0, high: 0, n: 0 };
  const random = seeded(seed);
  const means: number[] = [];
  for (let r = 0; r < RESAMPLES; r++) {
    let total = 0;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const s = samples[Math.floor(random() * n)];
      const w = s.weight ?? 1;
      total += w;
      sum += w * s.value;
    }
    means.push(total === 0 ? 0 : sum / total);
  }
  return { value, low: percentile(means, 0.025), high: percentile(means, 0.975), n };
}

export const reciprocalRank = (ranked: readonly string[], gold: ReadonlySet<string>): number => {
  const at = ranked.findIndex((id) => gold.has(id));
  return at === -1 ? 0 : 1 / (at + 1);
};

/** 1 when any gold item is in the top k, else 0. */
export const hitAt = (ranked: readonly string[], gold: ReadonlySet<string>, k: number): number =>
  ranked.slice(0, k).some((id) => gold.has(id)) ? 1 : 0;

/** Binary-relevance nDCG at k. */
export function ndcgAt(ranked: readonly string[], gold: ReadonlySet<string>, k: number): number {
  if (gold.size === 0) return 0;
  const gain = (position: number): number => 1 / Math.log2(position + 2);
  const dcg = ranked.slice(0, k).reduce((sum, id, i) => (gold.has(id) ? sum + gain(i) : sum), 0);
  let ideal = 0;
  for (let i = 0; i < Math.min(k, gold.size); i++) ideal += gain(i);
  return dcg / ideal;
}
