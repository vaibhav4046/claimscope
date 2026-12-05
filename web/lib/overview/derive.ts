/**
 * Numbers behind the Overview headline sentences. Everything is computed from the artifacts so no
 * sentence carries a hard-coded figure. Importers: components/overview/*.
 * Inputs: Stats19Summary from lib/contracts/metrics.ts, and the as-of and build dates of Live.
 */
import type { Stats19Summary } from "@/lib/contracts";
import { medianOf, topCellShare } from "./density";

type Hexes = Stats19Summary["hexes"];
type SpeedRows = Stats19Summary["severityBySpeedLimit"];
type CarRows = Stats19Summary["casualtiesPerCar"];
type YearRows = Stats19Summary["bySeverityYear"];

/** "2021 to 2024", or a single year when the file holds one. */
export function formatYearRange(years: readonly number[]): string {
  if (years.length === 0) return "no years";
  const first = Math.min(...years);
  const last = Math.max(...years);
  return first === last ? String(first) : `${first} to ${last}`;
}

export interface HexSummary {
  readonly cells: number;
  readonly collisions: number;
  readonly maxCount: number;
  readonly medianCount: number;
  /** Share of all binned collisions held by the densest 1% of cells. */
  readonly topOnePercentShare: number;
}

export function summariseHexes(hexes: Hexes): HexSummary {
  const counts = hexes.map((hex) => hex.count);
  return {
    cells: hexes.length,
    collisions: counts.reduce((sum, count) => sum + count, 0),
    maxCount: counts.reduce((max, count) => Math.max(max, count), 0),
    medianCount: medianOf(counts),
    topOnePercentShare: topCellShare(counts, 0.01),
  };
}

interface SpeedPoint {
  readonly speedLimit: number;
  readonly share: number;
  readonly collisions: number;
}

export interface SpeedSummary {
  readonly worst: SpeedPoint;
  readonly mildest: SpeedPoint;
  readonly commonest: SpeedPoint;
  /** Worst share divided by mildest share. */
  readonly ratio: number;
  /** Share of all collisions that happen on the most common limit. */
  readonly commonestShareOfCollisions: number;
}

export function summariseSpeed(rows: SpeedRows): SpeedSummary | undefined {
  if (rows.length === 0) return undefined;
  const points = rows.map((row) => ({
    speedLimit: row.speedLimit,
    share: row.killedOrSeriousShare,
    collisions: row.collisions,
  }));
  const worst = points.reduce((best, point) => (point.share > best.share ? point : best));
  const mildest = points.reduce((best, point) => (point.share < best.share ? point : best));
  const commonest = points.reduce((best, point) => (point.collisions > best.collisions ? point : best));
  const total = points.reduce((sum, point) => sum + point.collisions, 0);
  return {
    worst,
    mildest,
    commonest,
    ratio: mildest.share === 0 ? 0 : worst.share / mildest.share,
    commonestShareOfCollisions: total === 0 ? 0 : commonest.collisions / total,
  };
}

/** Where the casualties-per-car tail drops under one car in a hundred. */
export const TAIL_CUT = 0.01;

export interface TailSummary {
  /** Share of cars with no casualty at all. */
  readonly noCasualtyShare: number;
  /** Smallest casualty count whose "this many or more" share is under TAIL_CUT. */
  readonly fromCasualties: number;
  readonly tailShare: number;
  /** The tail share as "one car in N". */
  readonly oneIn: number;
}

export function summariseTail(rows: CarRows): TailSummary | undefined {
  if (rows.length === 0) return undefined;
  const sorted = [...rows].sort((a, b) => a.casualties - b.casualties);
  const tailFrom = (casualties: number): number =>
    sorted.filter((row) => row.casualties >= casualties).reduce((sum, row) => sum + row.share, 0);
  const candidates = sorted.filter((row) => row.casualties >= 1);
  const cut = candidates.find((row) => tailFrom(row.casualties) < TAIL_CUT) ?? candidates[candidates.length - 1];
  if (!cut) return undefined;
  const tailShare = tailFrom(cut.casualties);
  return {
    noCasualtyShare: sorted.find((row) => row.casualties === 0)?.share ?? 0,
    fromCasualties: cut.casualties,
    tailShare,
    oneIn: tailShare > 0 ? Math.round(1 / tailShare) : 0,
  };
}

export interface YearLine {
  readonly year: number;
  readonly fatal: number;
  readonly serious: number;
  readonly slight: number;
  readonly total: number;
  readonly killedOrSeriousShare: number;
}

export interface YearsSummary {
  readonly lines: readonly YearLine[];
  readonly total: number;
  readonly fatal: number;
  readonly killedOrSeriousShare: number;
  readonly days: number;
  readonly perDay: number;
}

function daysInYear(year: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 366 : 365;
}

export function summariseYears(rows: YearRows): YearsSummary {
  const lines = [...rows]
    .sort((a, b) => a.year - b.year)
    .map((row) => {
      const total = row.fatal + row.serious + row.slight;
      return { ...row, total, killedOrSeriousShare: total === 0 ? 0 : (row.fatal + row.serious) / total };
    });
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  const fatal = lines.reduce((sum, line) => sum + line.fatal, 0);
  const serious = lines.reduce((sum, line) => sum + line.serious, 0);
  const days = lines.reduce((sum, line) => sum + daysInYear(line.year), 0);
  return {
    lines,
    total,
    fatal,
    killedOrSeriousShare: total === 0 ? 0 : (fatal + serious) / total,
    days,
    perDay: days === 0 ? 0 : total / days,
  };
}

/** A list older than this, measured against the build time, is called stale in words. */
export const STALE_AFTER_DAYS = 14;
const MS_PER_DAY = 86_400_000;

export interface Freshness {
  readonly days: number;
  readonly stale: boolean;
}

/** Whole days between a list's as-of date (a calendar date, read as UTC) and the build instant. */
export function listFreshness(asOf: string, builtAt: string): Freshness {
  const days = Math.floor((Date.parse(builtAt) - Date.parse(asOf)) / MS_PER_DAY);
  const clamped = Number.isFinite(days) ? Math.max(0, days) : 0;
  return { days: clamped, stale: clamped > STALE_AFTER_DAYS };
}
