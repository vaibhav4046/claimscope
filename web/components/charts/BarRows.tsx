import type { ReactNode } from "react";

export interface BarRow {
  label: ReactNode;
  value: number;
  /** Text shown at the end of the bar. Defaults to the raw value. */
  display?: string;
  /** Small text under the label. */
  note?: ReactNode;
}

interface BarRowsProps {
  rows: readonly BarRow[];
  /** Value that fills the track. Defaults to the largest value. */
  max?: number;
  tone?: "data" | "signal";
  /** Accessible name for the list. */
  label: string;
  /** Width of the label column. */
  labelWidth?: string;
}

/**
 * Horizontal bars as a plain list: label, track, value. HTML rather than SVG so the text wraps,
 * scales with the user's font size and is read in order by assistive technology.
 */
export function BarRows({ rows, max, tone = "data", label, labelWidth = "9rem" }: BarRowsProps) {
  const top = max ?? Math.max(...rows.map((row) => row.value), Number.EPSILON);
  const fill = tone === "signal" ? "bg-signal" : "bg-data";
  return (
    <ul aria-label={label} className="space-y-2">
      {rows.map((row, index) => {
        const share = Math.min(1, Math.max(0, row.value / top));
        return (
          <li
            key={index}
            className="grid items-center gap-x-3 text-sm"
            style={{ gridTemplateColumns: `minmax(0, ${labelWidth}) minmax(0, 1fr) auto` }}
          >
            <span className="min-w-0 text-ink">
              {row.label}
              {row.note ? <span className="block text-xs text-ink-3">{row.note}</span> : null}
            </span>
            <span className="h-3 bg-paper-2" aria-hidden="true">
              <span className={`block h-full ${fill}`} style={{ width: `${(share * 100).toFixed(2)}%` }} />
            </span>
            <span className="num min-w-[3.5rem] text-end text-ink">{row.display ?? String(row.value)}</span>
          </li>
        );
      })}
    </ul>
  );
}
