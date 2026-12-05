import { formatInt } from "@/lib/format";
import { linearStep, rampColor } from "@/lib/overview/density";
import {
  DAY_NAMES,
  DAY_SHORT,
  HOURS_PER_DAY,
  WEEKDAY_ROWS,
  hourLabel,
  hourSpan,
  type HourRange,
} from "@/lib/overview/heat";

/*
 * Hour-by-weekday heat grid, drawn as plain SVG so it renders on the server with no script.
 * Importers: components/overview/TimeOfWeek.tsx. Input: Stats19Summary["hourByDow"].
 * Units in the viewBox are CSS pixels at the size the grid is designed for; below that width the
 * grid scrolls sideways inside its own region instead of shrinking the labels.
 */
const STEPS = 8;
const LABEL_WIDTH = 38;
const COLUMN = 28;
const ROW = 26;
const GAP = 2;
const TOP = 22;
const WIDTH = LABEL_WIDTH + HOURS_PER_DAY * COLUMN + GAP;
const HEIGHT = TOP + 7 * ROW + GAP;
const TICK_EVERY_HOURS = 3;

type Grid = readonly (readonly number[])[];

interface HeatGridProps {
  values: Grid;
  /** Plural noun for the tooltips and legend, such as "collisions". */
  unit: string;
  /** Accessible name: the finding in a sentence. */
  label: string;
  /** Busiest cell, drawn with a solid outline. */
  peak?: { day: number; hour: number };
  /** Hour ranges outlined across Monday to Friday. */
  peaks?: readonly HourRange[];
}

function maxOf(values: Grid): number {
  return values.reduce((top, row) => row.reduce((inner, count) => Math.max(inner, count), top), 0);
}

function Cells({ values, unit, max }: { values: Grid; unit: string; max: number }) {
  return (
    <g>
      {values.flatMap((row, day) =>
        row.map((count, hour) => (
          <rect
            key={`${day}-${hour}`}
            x={LABEL_WIDTH + hour * COLUMN}
            y={TOP + day * ROW}
            width={COLUMN - GAP}
            height={ROW - GAP}
            strokeWidth={1.5}
            className="stroke-transparent hover:stroke-ink"
            style={{ fill: rampColor(linearStep(count, max, STEPS), STEPS) }}
          >
            <title>{`${DAY_NAMES[day]} ${hourSpan(hour)}: ${formatInt(count)} ${unit}`}</title>
          </rect>
        )),
      )}
    </g>
  );
}

function Axes() {
  const ticks = Array.from({ length: HOURS_PER_DAY / TICK_EVERY_HOURS }, (_, index) => index * TICK_EVERY_HOURS);
  return (
    <g className="num fill-ink-3" fontSize={11}>
      {ticks.map((hour) => (
        <text key={hour} x={LABEL_WIDTH + hour * COLUMN} y={TOP - 8}>
          {hourLabel(hour)}
        </text>
      ))}
      {DAY_SHORT.map((day, index) => (
        <text
          key={day}
          x={LABEL_WIDTH - 8}
          y={TOP + index * ROW + (ROW - GAP) / 2}
          textAnchor="end"
          dominantBaseline="central"
          className="fill-ink-2"
        >
          {day}
        </text>
      ))}
    </g>
  );
}

function Outlines({ peak, peaks }: { peak?: HeatGridProps["peak"]; peaks: readonly HourRange[] }) {
  return (
    <g fill="none" className="stroke-ink" pointerEvents="none">
      {peaks.map((range) => (
        <rect
          key={range.from}
          x={LABEL_WIDTH + range.from * COLUMN - 1}
          y={TOP - 1}
          width={(range.to - range.from + 1) * COLUMN}
          height={WEEKDAY_ROWS * ROW}
          strokeWidth={1.25}
          strokeDasharray="4 3"
        />
      ))}
      {peak ? (
        <rect
          x={LABEL_WIDTH + peak.hour * COLUMN - 1.5}
          y={TOP + peak.day * ROW - 1.5}
          width={COLUMN - GAP + 3}
          height={ROW - GAP + 3}
          strokeWidth={2.25}
        />
      ) : null}
    </g>
  );
}

function KeyGlyph({ dashed }: { dashed: boolean }) {
  return (
    <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" focusable="false" className="shrink-0">
      <rect
        x="1"
        y="1"
        width="16"
        height="10"
        fill="none"
        className="stroke-ink"
        strokeWidth={dashed ? 1.25 : 2.25}
        strokeDasharray={dashed ? "4 3" : undefined}
      />
    </svg>
  );
}

function Legend({ max, unit, hasPeak, hasPeaks }: { max: number; unit: string; hasPeak: boolean; hasPeaks: boolean }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-2">
      <div className="flex items-center gap-2">
        <span className="num">0</span>
        <span aria-hidden="true" className="flex">
          {Array.from({ length: STEPS }, (_, step) => (
            <span key={step} className="block h-3 w-5" style={{ background: rampColor(step, STEPS) }} />
          ))}
        </span>
        <span className="num">{formatInt(max)}</span>
        <span>{unit} in one hour, over the whole period</span>
      </div>
      {hasPeaks ? (
        <span className="flex items-center gap-1.5">
          <KeyGlyph dashed />
          Weekday commuting peaks
        </span>
      ) : null}
      {hasPeak ? (
        <span className="flex items-center gap-1.5">
          <KeyGlyph dashed={false} />
          Busiest hour of the week
        </span>
      ) : null}
    </div>
  );
}

export function HeatGrid({ values, unit, label, peak, peaks = [] }: HeatGridProps) {
  const max = maxOf(values);
  return (
    <div>
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Heat grid of collisions by hour and weekday. Scrolls sideways on narrow screens."
      >
        <svg
          role="img"
          aria-label={label}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-auto w-full min-w-[40rem]"
        >
          <Axes />
          <Cells values={values} unit={unit} max={max} />
          <Outlines peak={peak} peaks={peaks} />
        </svg>
      </div>
      <Legend max={max} unit={unit} hasPeak={peak !== undefined} hasPeaks={peaks.length > 0} />
    </div>
  );
}

/** The same numbers as the grid, hours down the side, for screen readers and for checking. */
export function HeatGridTable({ values }: { values: Grid }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Collisions by hour of day and day of the week</caption>
      <thead>
        <tr>
          <th scope="col" className="sticky top-0">
            Hour
          </th>
          {DAY_SHORT.map((day) => (
            <th key={day} scope="col" className="is-num sticky top-0">
              {day}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: HOURS_PER_DAY }, (_, hour) => (
          <tr key={hour}>
            <th scope="row" className="num">
              {hourLabel(hour)}
            </th>
            {values.map((row, day) => (
              <td key={day} className="num is-num">
                {formatInt(row[hour] ?? 0)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
