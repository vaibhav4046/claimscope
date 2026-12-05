/**
 * Small synthetic tallies shaped like the STATS19 summary. They are NOT real collision counts,
 * only deterministic numbers that satisfy the contract and its sum constraints.
 */
import type { Stats19Summary } from "../../lib/contracts";
import { AREAS, CASUALTIES_PER_CAR, CASUALTY_TOTAL_CARS } from "./pools";
import { FIXED_TIME, round } from "./rng";

const YEARS = [2020, 2021, 2022, 2023, 2024] as const;
const SEVERITY: Record<number, readonly [number, number, number]> = {
  2020: [18, 140, 520],
  2021: [20, 150, 560],
  2022: [19, 155, 590],
  2023: [21, 160, 610],
  2024: [20, 158, 604],
};
const SPEED_LIMITS = [20, 30, 40, 50, 60, 70] as const;
const SPEED_WEIGHTS = [8, 50, 12, 8, 14, 8];
const SPEED_SERIOUS_SHARE = [0.12, 0.17, 0.22, 0.26, 0.31, 0.29];
const FORCE_WEIGHTS = [30, 22, 18, 12, 10, 8];

/** Splits an integer total across weights so the parts sum exactly (largest remainder). */
function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (w / sum) * total);
  const parts = exact.map(Math.floor);
  const order = exact.map((value, i) => [value - Math.floor(value), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const missing = total - parts.reduce((a, b) => a + b, 0);
  for (let k = 0; k < missing; k++) parts[order[k][1]] += 1;
  return parts;
}

function hourWeight(hour: number): number {
  const peak = (centre: number, height: number) => height * Math.exp(-((hour - centre) ** 2) / 8);
  return 1 + peak(8, 6) + peak(17, 8) + peak(13, 2);
}

export function buildStats19(): Stats19Summary {
  const bySeverityYear = YEARS.map((year) => {
    const [fatal, serious, slight] = SEVERITY[year];
    return { year, fatal, serious, slight };
  });
  const collisions = bySeverityYear.reduce((sum, y) => sum + y.fatal + y.serious + y.slight, 0);
  const weekday = [1.1, 1.15, 1.15, 1.2, 1.3, 0.9, 0.75];
  const cells = allocate(collisions, weekday.flatMap((d) => Array.from({ length: 24 }, (_, h) => d * hourWeight(h))));
  const speedCounts = allocate(collisions, SPEED_WEIGHTS);
  const forceCounts = allocate(collisions, FORCE_WEIGHTS);
  return {
    generatedAt: FIXED_TIME,
    years: [...YEARS],
    totals: { collisions, vehicles: Math.round(collisions * 1.8), casualties: Math.round(collisions * 1.3) },
    bySeverityYear,
    hourByDow: weekday.map((_, d) => cells.slice(d * 24, d * 24 + 24)),
    severityBySpeedLimit: SPEED_LIMITS.map((speedLimit, i) => ({
      speedLimit, collisions: speedCounts[i], killedOrSeriousShare: SPEED_SERIOUS_SHARE[i],
    })),
    casualtiesPerCar: CASUALTIES_PER_CAR.map((row) => ({ ...row, share: row.vehicles / CASUALTY_TOTAL_CARS })),
    hexes: Array.from({ length: 30 }, (_, i) => ({
      lon: round(-3 + (i % 6) * 0.5, 4), lat: round(51.5 + Math.floor(i / 6) * 0.6, 4), count: 10 + ((i * 37) % 90),
    })),
    topForces: AREAS.slice(0, FORCE_WEIGHTS.length).map((area, i) => ({ force: area.force, collisions: forceCounts[i] })),
  };
}
