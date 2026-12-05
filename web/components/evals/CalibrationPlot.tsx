import { ChartFrame } from "@/components/charts/ChartFrame";
import { LineChart, type LineSeries } from "@/components/charts/LineChart";
import { EmptyState } from "@/components/ui/States";
import type { ModelMetrics } from "@/lib/contracts";
import { formatShareTick, niceDomain } from "@/lib/evals/chart-math";
import { calibrationHeadline } from "@/lib/evals/headlines";
import { calibrationSummary, formatDeltaPoints, deltaPoints } from "@/lib/evals/metric-rules";
import { formatInt, formatPercent } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection } from "./EvalSection";
import { SourceLine } from "./Share";

type Bin = ModelMetrics["calibration"][number];

function BinTable({ bins }: { bins: readonly Bin[] }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Calibration bins: predicted probability, observed fraud rate and claims per bin</caption>
      <thead>
        <tr>
          <th scope="col">Bin</th>
          <th scope="col" className="is-num">Mean predicted</th>
          <th scope="col" className="is-num">Observed rate</th>
          <th scope="col" className="is-num">Gap</th>
          <th scope="col" className="is-num">Claims</th>
        </tr>
      </thead>
      <tbody>
        {bins.map((bin) => (
          <tr key={bin.bin}>
            <th scope="row" className="num">{bin.bin}</th>
            <td className="num is-num">{formatPercent(bin.meanPredicted)}</td>
            <td className="num is-num">{formatPercent(bin.observedRate)}</td>
            <td className="num is-num">{formatDeltaPoints(deltaPoints(bin.observedRate, bin.meanPredicted))}</td>
            <td className="num is-num">{formatInt(bin.n)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Predicted probability against the fraud rate actually seen, one marker per bin sized by its claims. */
export function CalibrationPlot({ bins, testRange }: { bins: ModelMetrics["calibration"]; testRange: string }) {
  const summary = calibrationSummary(bins);
  if (!summary) {
    return (
      <SubSection id={ANCHOR.modelsCalibration} title="Calibration">
        <EmptyState title="No calibration bins were reported">The metrics file holds no bin with a claim in it.</EmptyState>
      </SubSection>
    );
  }
  const headline = calibrationHeadline(summary);
  const [, top] = niceDomain(bins.flatMap((bin) => [bin.meanPredicted, bin.observedRate]));
  const observed: LineSeries = {
    id: "observed",
    label: "Observed",
    points: [...bins].sort((a, b) => a.meanPredicted - b.meanPredicted).map((bin) => ({ x: bin.meanPredicted, y: bin.observedRate, size: bin.n })),
    tone: "data",
    weight: 2,
    marker: "circle",
    markers: "points",
  };
  return (
    <SubSection
      id={ANCHOR.modelsCalibration}
      title="Calibration"
      note="The calibrator was fitted on the validation split and is checked here on the test split. Marker area shows how many claims fall in the bin, so small markers are noisy points."
    >
      <ChartFrame
        title={headline}
        subtitle="A well-calibrated model sits on the dashed diagonal: when it says 20%, about 20% of those claims are fraud."
        source={
          <SourceLine kinds={["model", "simulated"]}>
            Calibration bins from metrics_model.json, test split {testRange}.
          </SourceLine>
        }
        table={<BinTable bins={bins} />}
      >
        <LineChart
          id="calibration"
          name="Observed fraud rate against predicted probability, by bin"
          description={headline}
          series={[observed]}
          xDomain={[0, top]}
          yDomain={[0, top]}
          xTitle="Mean predicted probability in the bin"
          yTitle="Observed fraud rate in the bin"
          formatX={formatShareTick}
          formatY={formatShareTick}
          diagonal={{ label: "Perfect calibration" }}
          width={520}
          height={446}
        />
      </ChartFrame>
    </SubSection>
  );
}
