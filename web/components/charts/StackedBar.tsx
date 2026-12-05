import type { CSSProperties } from "react";
import { formatPercent } from "@/lib/format";

export interface StackSegment {
  id: string;
  label: string;
  /** Share of the whole, 0 to 1. */
  share: number;
  /** Tailwind background class. Ignored when `hatched` is set. */
  fill: string;
  /** Diagonal hatching instead of a flat fill, so a segment differs by pattern as well as by colour. */
  hatched?: boolean;
}

const HATCH: CSSProperties = {
  backgroundImage: "repeating-linear-gradient(135deg, var(--ink-3) 0 1px, transparent 1px 6px)",
};

function segmentStyle(segment: StackSegment): CSSProperties {
  const width = `${(Math.min(1, Math.max(0, segment.share)) * 100).toFixed(2)}%`;
  return segment.hatched ? { width, ...HATCH } : { width };
}

/** One bar split into labelled shares, with the numbers printed in a key under it. */
export function StackedBar({ segments, label }: { segments: readonly StackSegment[]; label: string }) {
  return (
    <div>
      <div role="img" aria-label={label} className="flex h-9 w-full border border-rule-strong bg-paper-2">
        {segments.map((segment) => (
          <span
            key={segment.id}
            className={`block h-full border-e-2 border-paper last:border-e-0 ${segment.hatched ? "" : segment.fill}`}
            style={segmentStyle(segment)}
          />
        ))}
      </div>
      <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-3">
        {segments.map((segment) => (
          <li key={segment.id} className="flex items-start gap-2 text-sm text-ink">
            <span
              aria-hidden="true"
              className={`mt-1 inline-block h-3 w-5 shrink-0 border border-rule-strong ${segment.hatched ? "bg-paper-2" : segment.fill}`}
              style={segment.hatched ? HATCH : undefined}
            />
            <span>
              {segment.label} <span className="num font-medium">{formatPercent(segment.share)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
