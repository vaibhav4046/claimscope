import { TruthReveal } from "@/components/case/TruthReveal";
import { BandMeter, ConformalTag } from "@/components/ui/RiskMarks";
import type { CaseFile } from "@/lib/contracts";
import { formatGbp, formatInt, formatPercent, formatProbability } from "@/lib/format";

function Cell({ label, children, note }: { label: string; children: React.ReactNode; note?: string }) {
  return (
    <div className="min-w-0 border-b border-rule-strong pb-3">
      <dt className="label">{label}</dt>
      <dd className="mt-1.5">
        {children}
        {note ? <span className="mt-1.5 block text-xs text-ink-3">{note}</span> : null}
      </dd>
    </div>
  );
}

function rankNote(c: CaseFile): string {
  return c.split === "test"
    ? "Position by probability within the test split. A prompt to look, not a finding."
    : `Ranks apply to the test split. This claim is in the ${c.split} split.`;
}

/**
 * The headline of the file: how likely the model thinks the claim is one of the simulator's
 * injected frauds, and how sure it is. The reveal sits beside it, closed.
 */
export function ScoreSummary({ c }: { c: CaseFile }) {
  const { risk } = c;
  return (
    <section aria-labelledby="score-summary-title" className="page-frame mt-8">
      <h2 id="score-summary-title" className="sr-only">
        Score summary
      </h2>
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <dl className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3">
          <Cell label="Fraud probability" note="Calibrated on held-out simulated claims.">
            <span className="num text-4xl font-medium leading-none text-ink" data-testid="case-probability">
              {formatProbability(risk.probability)}
            </span>
          </Cell>
          <Cell label="Risk band">
            <BandMeter band={risk.band} />
          </Cell>
          <Cell label="Conformal label" note="Split conformal prediction at 90 percent coverage.">
            <ConformalTag label={risk.conformal} />
          </Cell>
          <Cell label="Rank" note={rankNote(c)}>
            <span className="num text-2xl leading-none text-ink">{c.split === "test" ? `#${formatInt(risk.rank)}` : "Not ranked"}</span>
          </Cell>
          <Cell label="Expected loss" note="Probability times the amount claimed.">
            <span className="num text-2xl leading-none text-ink">{formatGbp(risk.expectedLoss)}</span>
          </Cell>
          <Cell label="Anomaly percentile" note="Unsupervised: how unusual the claim is within the test split.">
            <span className="num text-2xl leading-none text-ink">{formatPercent(risk.anomaly, 0)}</span>
          </Cell>
        </dl>
        <div className="self-start">
          <TruthReveal truth={c.truth} />
        </div>
      </div>
    </section>
  );
}
