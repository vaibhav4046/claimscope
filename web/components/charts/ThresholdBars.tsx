export interface ThresholdRow {
  label: string;
  value: number;
  /** Words naming the band, so the reference lines are never the only reading. */
  band: string;
}

export interface Threshold {
  value: number;
  label: string;
}

interface ThresholdBarsProps {
  rows: readonly ThresholdRow[];
  /** Value that fills the track. Bars past it are clipped at the end. */
  max: number;
  thresholds: readonly Threshold[];
  format: (value: number) => string;
  /** Accessible name for the list. */
  label: string;
}

/** Narrow screens put the track on its own line under the label; wider ones use three columns. */
const COLUMNS = "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_9.5rem]";

function position(value: number, max: number): string {
  return `${(Math.min(1, Math.max(0, value / max)) * 100).toFixed(2)}%`;
}

function ThresholdLabels({ thresholds, max }: { thresholds: readonly Threshold[]; max: number }) {
  return (
    <div aria-hidden="true" className={`grid gap-x-3 ${COLUMNS}`}>
      <span className="hidden sm:block" />
      <span className="relative col-span-2 block h-5 sm:col-span-1">
        {thresholds.map((threshold) => (
          <span
            key={threshold.label}
            className="num absolute top-0 -translate-x-1/2 whitespace-nowrap text-xs text-ink-2"
            style={{ left: position(threshold.value, max) }}
          >
            {threshold.label}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * Horizontal bars with vertical reference lines at fixed thresholds. HTML, so labels wrap and are
 * read in order. Each row also states its band in words.
 */
export function ThresholdBars({ rows, max, thresholds, format, label }: ThresholdBarsProps) {
  return (
    <div>
      <ThresholdLabels thresholds={thresholds} max={max} />
      <ul aria-label={label} className="space-y-1">
        {rows.map((row) => (
          <li key={row.label} className={`grid items-center gap-x-3 gap-y-1 py-1 text-sm ${COLUMNS}`}>
            <span className="num order-1 min-w-0 break-words text-ink">{row.label}</span>
            <span aria-hidden="true" className="relative order-3 col-span-2 block h-3 bg-paper-2 sm:order-2 sm:col-span-1">
              <span className="block h-full bg-data" style={{ width: position(row.value, max) }} />
              {thresholds.map((threshold) => (
                <span
                  key={threshold.label}
                  className="absolute -bottom-1 -top-1 w-px bg-ink"
                  style={{ left: position(threshold.value, max) }}
                />
              ))}
            </span>
            <span className="order-2 text-end text-ink sm:order-3">
              <span className="num">{format(row.value)}</span> <span className="text-xs text-ink-3">{row.band}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
