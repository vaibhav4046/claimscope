import { ChartFrame } from "@/components/charts/ChartFrame";
import { StackedBar, type StackSegment } from "@/components/charts/StackedBar";
import type { ModelMetrics } from "@/lib/contracts";
import { conformalHeadline } from "@/lib/evals/headlines";
import { formatPercent } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection } from "./EvalSection";
import { SourceLine } from "./Share";

type Conformal = ModelMetrics["conformal"];

function segmentsOf(conformal: Conformal): StackSegment[] {
  return [
    { id: "flag", label: "Flag: fraud only", share: conformal.flagShare, fill: "bg-signal" },
    { id: "clear", label: "Clear: honest only", share: conformal.clearShare, fill: "bg-ok" },
    { id: "uncertain", label: "Uncertain: both", share: conformal.uncertainShare, fill: "bg-paper-2", hatched: true },
  ];
}

function ConformalTable({ conformal }: { conformal: Conformal }) {
  const rows: [string, string][] = [
    ["Alpha", conformal.alpha.toFixed(2)],
    ["Coverage of true outcomes", formatPercent(conformal.coverage)],
    ["Flagged", formatPercent(conformal.flagShare)],
    ["Cleared", formatPercent(conformal.clearShare)],
    ["Uncertain", formatPercent(conformal.uncertainShare)],
  ];
  return (
    <table className="ledger">
      <caption className="sr-only">Conformal prediction results</caption>
      <thead>
        <tr>
          <th scope="col">Quantity</th>
          <th scope="col" className="is-num">Value</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row" className="font-normal">{name}</th>
            <td className="num is-num">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Split conformal prediction: how often the sets hold the truth, and how they divide the claims. */
export function ConformalPanel({ conformal }: { conformal: Conformal }) {
  const headline = conformalHeadline(conformal);
  const target = formatPercent(1 - conformal.alpha, 0);
  return (
    <SubSection
      id={ANCHOR.modelsConformal}
      title="Conformal coverage"
      note={`Coverage is the share of claims whose true outcome, fraud or honest, is inside the set of outcomes the model returns. A set holding one outcome is a confident call. A set holding both is uncertain, and those claims need a person. Setting alpha to ${conformal.alpha.toFixed(2)} asks the method to cover at least ${target} of true outcomes.`}
    >
      <ChartFrame
        title={headline}
        source={<SourceLine kinds={["model", "simulated"]}>Conformal results from metrics_model.json, test split.</SourceLine>}
        table={<ConformalTable conformal={conformal} />}
      >
        <StackedBar
          segments={segmentsOf(conformal)}
          label={`Share of claims flagged, cleared and uncertain: ${formatPercent(conformal.flagShare)}, ${formatPercent(conformal.clearShare)}, ${formatPercent(conformal.uncertainShare)}`}
        />
      </ChartFrame>
    </SubSection>
  );
}
