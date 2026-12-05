import type { ReactNode } from "react";
import { Provenance, type ProvenanceKind } from "@/components/ui/Provenance";
import { formatPercent, formatScore } from "@/lib/format";
import { formatDeltaPoints, isWeakShare } from "@/lib/evals/metric-rules";

/**
 * The word "weak" in a solid ink tag. It uses no hue at all, because signal red is reserved for
 * claim risk, and the word itself carries the meaning so colour is never the only cue.
 */
export function WeakTag() {
  return <span className="tag border-ink bg-ink text-paper">weak</span>;
}

/** A share as a percentage with the weak tag when it is under 0.5. Null means not applicable. */
export function ShareValue({ value, digits = 1 }: { value: number | null; digits?: number }) {
  if (value === null) return <span className="text-ink-3">n/a</span>;
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="num">{formatPercent(value, digits)}</span>
      {isWeakShare(value) ? <WeakTag /> : null}
    </span>
  );
}

/** A score such as PR-AUC to three decimals, tagged weak under 0.5 like every share on the page. */
export function ScoreValue({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span className="num">{formatScore(value)}</span>
      {isWeakShare(value) ? <WeakTag /> : null}
    </span>
  );
}

/** Signed percentage points under a value. The sign is part of the text, so it needs no colour. */
export function DeltaText({ points }: { points: number }) {
  return <span className="num block text-xs text-ink-3">{formatDeltaPoints(points)}</span>;
}

/** Provenance tags followed by a plain source sentence, for the line under a chart. */
export function SourceLine({ kinds, children }: { kinds: readonly ProvenanceKind[]; children: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {kinds.map((kind) => (
        <Provenance key={kind} kind={kind} />
      ))}
      <span>{children}</span>
    </span>
  );
}
