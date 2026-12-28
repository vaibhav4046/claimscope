import type { ScoreResult } from "@/lib/contracts";
import { BandMeter, ConformalTag } from "@/components/ui/RiskMarks";
import { formatPercent, humanise, plural, formatProbability } from "@/lib/format";
import { ContributionBars } from "./ContributionBars";
import { formatFeatureValue } from "./contributionLayout";
import { bandShift, formatPointsChange, type FeatureChange, type WhatIfBaseline } from "./whatIfLogic";

/** Before and after for one re-score: a headline sentence, a small ledger, then what drives the new score. */

const TOP_CONTRIBUTIONS = 12;
const SHIFT_WORDS = { raised: "Raised", lowered: "Lowered", unchanged: "Unchanged" } as const;

function headline(before: number, after: number, change: string): string {
  if (change === "0.0 pp") return `The probability does not move: it stays at ${formatPercent(after)}.`;
  return `The probability moves from ${formatPercent(before)} to ${formatPercent(after)} (${change}).`;
}

function ChangedValues({ changes }: { changes: readonly FeatureChange[] }) {
  return (
    <p className="mt-1.5 max-w-[70ch] text-sm text-ink-2">
      Scored again with {plural(changes.length, "changed value")}:{" "}
      {changes.map((item, index) => (
        <span key={item.feature}>
          {index > 0 ? "; " : ""}
          {humanise(item.feature)} <span className="num">{formatFeatureValue(item.from)}</span> to{" "}
          <span className="num">{formatFeatureValue(item.to)}</span>
        </span>
      ))}
      .
    </p>
  );
}

function BeforeAfterTable({ baseline, result }: { baseline: WhatIfBaseline; result: ScoreResult }) {
  const change = formatPointsChange(baseline.probability, result.probability);
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Score before and after the change">
      <table className="ledger">
        <caption className="sr-only">Score before and after the change</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Fraud probability</th>
            <td className="num">{formatProbability(baseline.probability)}</td>
            <td className="num">{formatProbability(result.probability)}</td>
            <td className="num">{change}</td>
          </tr>
          <tr>
            <th scope="row">Risk band</th>
            <td>
              <BandMeter band={baseline.band} />
            </td>
            <td>
              <BandMeter band={result.band} />
            </td>
            <td>{SHIFT_WORDS[bandShift(baseline.band, result.band)]}</td>
          </tr>
          <tr>
            <th scope="row">Conformal label</th>
            <td>
              <ConformalTag label={baseline.conformal} />
            </td>
            <td>
              <ConformalTag label={result.conformal} />
            </td>
            <td>{baseline.conformal === result.conformal ? "Unchanged" : "Changed"}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

interface WhatIfResultProps {
  baseline: WhatIfBaseline;
  result: ScoreResult;
  changes: readonly FeatureChange[];
}

export function WhatIfResult({ baseline, result, changes }: WhatIfResultProps) {
  const shown = result.contributions.slice(0, TOP_CONTRIBUTIONS);
  return (
    <div className="enter">
      <p className="font-serif text-lg leading-snug text-ink">
        {headline(baseline.probability, result.probability, formatPointsChange(baseline.probability, result.probability))}
      </p>
      <ChangedValues changes={changes} />
      <div className="mt-4">
        <BeforeAfterTable baseline={baseline} result={result} />
      </div>
      <p className="mt-2 max-w-[70ch] text-xs text-ink-3">
        Probabilities are calibrated on simulated claims, so they describe the benchmark, not a real fraud rate.
      </p>
      <h4 className="mt-8 font-serif text-lg font-medium text-ink">What drives the new score</h4>
      <p className="mt-0.5 text-sm text-ink-3">
        The {shown.length} largest of {plural(result.contributions.length, "feature")} by absolute contribution.
      </p>
      <div className="mt-4 max-w-3xl">
        <ContributionBars contributions={shown} label="Contributions to the re-scored risk" />
      </div>
    </div>
  );
}
