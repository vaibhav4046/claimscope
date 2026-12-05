import { ChartFrame } from "@/components/charts/ChartFrame";
import { LineChart, type LineSeries } from "@/components/charts/LineChart";
import { EmptyState } from "@/components/ui/States";
import { Stat, StatList } from "@/components/ui/Stat";
import type { ModelMetrics } from "@/lib/contracts";
import { formatGbpCompact, formatShareTick, niceDomain } from "@/lib/evals/chart-math";
import { costHeadline } from "@/lib/evals/headlines";
import { costSummary } from "@/lib/evals/metric-rules";
import { formatGbp, formatPercent } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection } from "./EvalSection";
import { SourceLine } from "./Share";

type Curve = ModelMetrics["costCurve"];

function seriesOf(curve: Curve, id: string, label: string, pick: (point: Curve[number]) => number): LineSeries {
  const points = [...curve].sort((a, b) => a.reviewPct - b.reviewPct).map((point) => ({ x: point.reviewPct, y: pick(point) }));
  return { id, label, points, tone: "data", weight: 2.5, marker: "circle", markers: [] };
}

function CostTable({ curve }: { curve: Curve }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Net saving and share of fraud value caught by share of claims reviewed</caption>
      <thead>
        <tr>
          <th scope="col" className="is-num">Claims reviewed</th>
          <th scope="col" className="is-num">Net saving</th>
          <th scope="col" className="is-num">Fraud value caught</th>
        </tr>
      </thead>
      <tbody>
        {curve.map((point) => (
          <tr key={point.reviewPct}>
            <td className="num is-num">{point.reviewPct}%</td>
            <td className="num is-num">{formatGbp(point.netSavingGbp)}</td>
            <td className="num is-num">{formatPercent(point.fraudValueCaughtShare)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface CostCurveProps {
  curve: Curve;
  assumptions: ModelMetrics["costAssumptions"];
  testRange: string;
}

/** Net saving and value caught against the share of claims reviewed, with the assumptions beside them. */
export function CostCurve({ curve, assumptions, testRange }: CostCurveProps) {
  const summary = costSummary(curve);
  if (!summary) {
    return (
      <SubSection id={ANCHOR.modelsCost} title="Cost curve">
        <EmptyState title="No cost curve was reported">The metrics file holds no points for it.</EmptyState>
      </SubSection>
    );
  }
  const headline = costHeadline(summary);
  const xDomain = niceDomain(curve.map((point) => point.reviewPct));
  const { peak } = summary;
  return (
    <SubSection id={ANCHOR.modelsCost} title="Cost curve">
      <div className="grid gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_15rem]">
        <ChartFrame
          title={headline}
          subtitle="Claims are reviewed in order of model score, highest first. Net saving is what is recovered from the fraud found, minus the cost of every review."
          source={
            <SourceLine kinds={["model", "simulated"]}>
              Cost curve from metrics_model.json, test split {testRange}. Fraud value is the simulated claim amounts.
            </SourceLine>
          }
          table={<CostTable curve={curve} />}
        >
          <div className="space-y-8">
            <LineChart
              id="cost-saving"
              name="Net saving in pounds by share of claims reviewed"
              description={headline}
              series={[seriesOf(curve, "saving", "Net saving", (point) => point.netSavingGbp)]}
              xDomain={xDomain}
              yDomain={niceDomain(curve.map((point) => point.netSavingGbp))}
              xTitle="Share of claims reviewed (%)"
              yTitle="Net saving (GBP)"
              formatX={(value) => `${value}%`}
              formatY={formatGbpCompact}
              callout={{ x: peak.reviewPct, y: peak.netSavingGbp, label: `Peak ${formatGbp(peak.netSavingGbp)}` }}
              height={300}
            />
            <LineChart
              id="cost-caught"
              name="Share of fraud value caught by share of claims reviewed"
              description={`Share of fraud value caught reaches ${formatPercent(peak.fraudValueCaughtShare)} at the saving peak.`}
              series={[seriesOf(curve, "caught", "Value caught", (point) => point.fraudValueCaughtShare)]}
              xDomain={xDomain}
              yDomain={[0, 1]}
              xTitle="Share of claims reviewed (%)"
              yTitle="Share of fraud value caught"
              formatX={(value) => `${value}%`}
              formatY={formatShareTick}
              height={300}
            />
          </div>
        </ChartFrame>
        <aside aria-label="Cost assumptions" className="self-start">
          <p className="label mb-3 border-b border-ink pb-2">Cost assumptions</p>
          <StatList>
            <Stat label="Cost of one review" value={formatGbp(assumptions.investigationCostGbp)} />
            <Stat label="Fraud value recovered" value={formatPercent(assumptions.recoveryShare, 0)} unit="of what is caught" />
          </StatList>
          <p className="mt-4 text-sm text-ink-2">
            Both figures are assumptions set for this benchmark, not measured costs. Change them and the peak moves.
          </p>
        </aside>
      </div>
    </SubSection>
  );
}
