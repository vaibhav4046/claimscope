/**
 * Summary of the hour-by-weekday collision grid, computed from the data so the headline sentence
 * is never hard-coded. Importers: components/charts/HeatGrid.tsx, components/overview/TimeOfWeek.tsx.
 * Input shape: Stats19Summary["hourByDow"], 7 rows Monday to Sunday by 24 hours.
 */

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const HOURS_PER_DAY = 24;
export const WEEKDAY_ROWS = 5;

export interface HourRange {
  /** First hour, inclusive. */
  readonly from: number;
  /** Last hour, inclusive. */
  readonly to: number;
}

/** 07:00 to 09:59 and 15:00 to 18:59, the usual commuting peaks. Applied to Monday to Friday only. */
export const COMMUTE_PEAKS: readonly HourRange[] = [
  { from: 7, to: 9 },
  { from: 15, to: 18 },
];

/** Midnight to 02:59, where weekend nights stand out from weekday nights. */
export const SMALL_HOURS: HourRange = { from: 0, to: 2 };

export interface HeatCellRef {
  readonly day: number;
  readonly hour: number;
  readonly count: number;
}

export interface HeatSummary {
  readonly total: number;
  readonly max: number;
  readonly busiest: HeatCellRef;
  readonly quietest: HeatCellRef;
  /** Share of all collisions that fall in a weekday commuting peak. */
  readonly commuteShare: number;
  /** Share of the 168 hours of the week that those peaks cover. */
  readonly commuteHoursShare: number;
  /** Collisions per weekend day divided by collisions per weekday, between midnight and 03:00. */
  readonly smallHoursWeekendRatio: number;
}

type Grid = readonly (readonly number[])[];

function sumHours(row: readonly number[], range: HourRange): number {
  let sum = 0;
  for (let hour = range.from; hour <= range.to; hour += 1) sum += row[hour] ?? 0;
  return sum;
}

function meanOver(grid: Grid, rows: readonly number[], range: HourRange): number {
  const total = rows.reduce((sum, row) => sum + sumHours(grid[row] ?? [], range), 0);
  return rows.length === 0 ? 0 : total / rows.length;
}

function extremes(grid: Grid): { busiest: HeatCellRef; quietest: HeatCellRef } {
  let busiest: HeatCellRef = { day: 0, hour: 0, count: -Infinity };
  let quietest: HeatCellRef = { day: 0, hour: 0, count: Infinity };
  grid.forEach((row, day) => {
    row.forEach((count, hour) => {
      if (count > busiest.count) busiest = { day, hour, count };
      if (count < quietest.count) quietest = { day, hour, count };
    });
  });
  return { busiest, quietest };
}

export function summariseHeat(grid: Grid): HeatSummary {
  const total = grid.reduce((sum, row) => sum + row.reduce((inner, count) => inner + count, 0), 0);
  const { busiest, quietest } = extremes(grid);
  const weekdays = Array.from({ length: Math.min(WEEKDAY_ROWS, grid.length) }, (_, row) => row);
  const weekend = Array.from({ length: Math.max(0, grid.length - WEEKDAY_ROWS) }, (_, row) => row + WEEKDAY_ROWS);
  const inPeaks = weekdays.reduce(
    (sum, row) => sum + COMMUTE_PEAKS.reduce((inner, range) => inner + sumHours(grid[row], range), 0),
    0,
  );
  const peakHours = COMMUTE_PEAKS.reduce((hours, range) => hours + range.to - range.from + 1, 0);
  const weekdayNight = meanOver(grid, weekdays, SMALL_HOURS);
  return {
    total,
    max: busiest.count,
    busiest,
    quietest,
    commuteShare: total === 0 ? 0 : inPeaks / total,
    commuteHoursShare: (peakHours * weekdays.length) / (HOURS_PER_DAY * Math.max(1, grid.length)),
    smallHoursWeekendRatio: weekdayNight === 0 ? 0 : meanOver(grid, weekend, SMALL_HOURS) / weekdayNight,
  };
}

/** "17:00", the start of an hour of the day. */
export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** "17:00 to 17:59", the full span of an hour of the day. */
export function hourSpan(hour: number): string {
  return rangeSpan({ from: hour, to: hour });
}

/** "07:00 to 09:59", from the start of the first hour to the end of the last. */
export function rangeSpan(range: HourRange): string {
  return `${hourLabel(range.from)} to ${String(range.to).padStart(2, "0")}:59`;
}
