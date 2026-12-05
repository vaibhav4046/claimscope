import { BarRows } from "@/components/charts/BarRows";
import { ChartFrame } from "@/components/charts/ChartFrame";
import type { ModelMetrics } from "@/lib/contracts";
import { importanceHeadline } from "@/lib/evals/headlines";
import { rankFeatures } from "@/lib/evals/metric-rules";
import { formatPercent } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection } from "./EvalSection";
import { SourceLine } from "./Share";

const SHOWN = 12;

/** Top features by gain, as a share of the total gain over every feature. */
export function ImportancePanel({ importance }: { importance: ModelMetrics["featureImportance"] }) {
  const ranked = rankFeatures(importance);
  const shown = ranked.slice(0, SHOWN);
  return (
    <SubSection
      id={ANCHOR.modelsImportance}
      title="Feature importance"
      note="Gain is how much the supervised model's splits improved its fit using each feature. It describes this model, not cause and effect, and features that share information split the credit between them."
    >
      <ChartFrame
        title={importanceHeadline(ranked)}
        subtitle={`The ${Math.min(SHOWN, ranked.length)} features with the most gain, of ${ranked.length}, as a share of total gain.`}
        source={
          <SourceLine kinds={["model", "simulated"]}>Feature gain from metrics_model.json. The table lists every feature.</SourceLine>
        }
        table={
          <table className="ledger">
            <caption className="sr-only">Gain of every feature</caption>
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col" className="is-num">Gain</th>
                <th scope="col" className="is-num">Share of total</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((item) => (
                <tr key={item.feature}>
                  <th scope="row" className="num whitespace-normal break-words font-normal">{item.feature}</th>
                  <td className="num is-num">{item.gain.toFixed(2)}</td>
                  <td className="num is-num">{formatPercent(item.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <BarRows
          label="Feature gain as a share of total gain"
          labelWidth="10rem"
          rows={shown.map((item) => ({
            label: <span className="num break-words">{item.feature}</span>,
            value: item.share,
            display: formatPercent(item.share),
          }))}
        />
      </ChartFrame>
    </SubSection>
  );
}
