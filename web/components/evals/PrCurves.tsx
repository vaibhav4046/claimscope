import { ChartFrame } from "@/components/charts/ChartFrame";
import { LineChart, type LineSeries } from "@/components/charts/LineChart";
import type { ModelMetrics } from "@/lib/contracts";
import { formatShareTick, interpolateAt, thinPoints, type Point } from "@/lib/evals/chart-math";
import { prCurveHeadline } from "@/lib/evals/headlines";
import { modelLabel } from "@/lib/evals/metric-rules";
import { formatPercent } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection } from "./EvalSection";
import { SourceLine } from "./Share";

type Curve = ModelMetrics["prCurves"][number];
type Style = Pick<LineSeries, "tone" | "dash" | "weight" | "marker" | "markers">;

/**
 * Each model has its own dash pattern, marker shape and marker positions, so the four lines stay
 * apart in greyscale and under colour-vision differences. Marker positions are staggered so they
 * do not pile up where the curves meet.
 */
const STYLES: Record<string, Style> = {
  hybrid: { tone: "data", weight: 2.75, marker: "diamond", markers: [0.1, 0.4, 0.7, 0.95] },
  lightgbm: { tone: "data-2", dash: "8 4", weight: 2.25, marker: "square", markers: [0.15, 0.45, 0.75] },
  anomaly: { tone: "ink-2", dash: "2 3", weight: 2, marker: "triangle", markers: [0.2, 0.5, 0.8] },
  rules: { tone: "ink-3", dash: "10 3 2 3", weight: 2, marker: "circle", markers: [0.25, 0.55, 0.85] },
};
const FALLBACK_STYLE: Style = { tone: "ink-3", weight: 2, marker: "circle", markers: [0.3, 0.6] };
const MAX_POINTS = 160;
const RECALL_LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

function asPoints(curve: Curve): Point[] {
  return curve.points.map((point) => ({ x: point.recall, y: point.precision }));
}

function toSeries(curve: Curve): LineSeries {
  const sorted = asPoints(curve).sort((a, b) => a.x - b.x);
  return { id: curve.model, label: modelLabel(curve.model), points: thinPoints(sorted, MAX_POINTS), ...(STYLES[curve.model] ?? FALLBACK_STYLE) };
}

function PrTable({ curves }: { curves: ModelMetrics["prCurves"] }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Precision of each model at selected recall levels, read off the curves</caption>
      <thead>
        <tr>
          <th scope="col">Recall</th>
          {curves.map((curve) => (
            <th key={curve.model} scope="col" className="is-num">
              {modelLabel(curve.model)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {RECALL_LEVELS.map((level) => (
          <tr key={level}>
            <th scope="row" className="num">
              {formatPercent(level, 0)}
            </th>
            {curves.map((curve) => {
              const precision = interpolateAt(asPoints(curve), level);
              return (
                <td key={curve.model} className="num is-num">
                  {precision === null ? <span className="text-ink-3">n/a</span> : formatPercent(precision)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface PrCurvesProps {
  curves: ModelMetrics["prCurves"];
  baseRate: number;
  /** Test split dates in words, for the source line. */
  testRange: string;
}

/** Precision against recall for every model on one set of axes, with the random-flagger line. */
export function PrCurves({ curves, baseRate, testRange }: PrCurvesProps) {
  const headline = prCurveHeadline(curves, baseRate);
  return (
    <SubSection id={ANCHOR.modelsPrCurves} title="Precision and recall">
      <ChartFrame
        title={headline}
        subtitle="Precision is the share of flagged claims that are fraud. Recall is the share of fraud that gets flagged. Higher and further right is better."
        source={
          <SourceLine kinds={["model", "simulated"]}>
            Precision-recall curves from metrics_model.json, test split {testRange}. Curves are drawn from at most {MAX_POINTS} points each.
          </SourceLine>
        }
        table={<PrTable curves={curves} />}
      >
        <LineChart
          id="pr-curves"
          name="Precision against recall for each model"
          description={headline}
          series={curves.map(toSeries)}
          xDomain={[0, 1]}
          yDomain={[0, 1]}
          xTitle="Recall (share of fraud flagged)"
          yTitle="Precision (share of flags that are fraud)"
          formatX={formatShareTick}
          formatY={formatShareTick}
          hLines={[{ value: baseRate, label: `Random flagger ${formatPercent(baseRate)}` }]}
          width={640}
          height={380}
        />
      </ChartFrame>
    </SubSection>
  );
}
