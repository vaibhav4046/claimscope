import type { ReactNode } from "react";
import type { ModelMetrics } from "@/lib/contracts";
import { formatInt, formatPercent } from "@/lib/format";
import type { QualityReport } from "@/lib/quality/report";

/*
 * The three results a reader needs first: what works, what does not, and what caution costs.
 * Every figure is read from the stored metrics; none is typed here.
 */

function Finding({ figure, children }: { figure: string; children: ReactNode }) {
  return (
    <li className="border-t border-rule-strong pt-3">
      <p className="num text-2xl font-medium leading-none text-ink">{figure}</p>
      <p className="mt-2 max-w-[40ch] text-sm text-ink-2">{children}</p>
    </li>
  );
}

export function Findings({ metrics, quality }: { metrics: ModelMetrics; quality: QualityReport | null }) {
  const recallAt5 = (name: string): number | undefined =>
    metrics.models.find((model) => model.name === name)?.top.find((top) => top.topPct === 5)?.recall;
  const score = recallAt5("lightgbm");
  const rules = recallAt5("rules");
  const unseen = metrics.holdout.flatMap((row) => row.recall.lightgbm ?? []);
  return (
    <ul aria-label="Main results" className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-3">
      {score === undefined || rules === undefined ? null : (
        <Finding figure={formatPercent(score)}>
          of the planted fraud is found by checking the top 5% of {formatInt(metrics.dataset.splits.test.n)} simulated 2024
          claims, ranked by the model score. Hand-written rules find {formatPercent(rules)}.
        </Finding>
      )}
      {unseen.length === 0 ? null : (
        <Finding figure={`${formatPercent(Math.min(...unseen))} to ${formatPercent(Math.max(...unseen))}`}>
          is all it finds of a fraud pattern it never saw in training, depending on the pattern. This is the main weakness.
        </Finding>
      )}
      {quality === null ? null : (
        <Finding figure={formatPercent(quality.harness.system.referralRecall.value)}>
          of fraud is referred by the investigator, which needs two kinds of evidence to agree. The score alone would refer{" "}
          {formatPercent(quality.harness.baseline.referralRecall.value)}. Caution costs catches.
        </Finding>
      )}
    </ul>
  );
}
