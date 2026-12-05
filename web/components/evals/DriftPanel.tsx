import { ChartFrame } from "@/components/charts/ChartFrame";
import { ThresholdBars } from "@/components/charts/ThresholdBars";
import type { ModelMetrics } from "@/lib/contracts";
import { driftHeadline } from "@/lib/evals/headlines";
import { PSI_BAND_LABEL, PSI_MAJOR, PSI_MODERATE, psiBand } from "@/lib/evals/metric-rules";
import { ANCHOR } from "./anchors";
import { SubSection } from "./EvalSection";
import { SourceLine } from "./Share";

const SHOWN = 12;

function DriftTable({ drift }: { drift: ModelMetrics["drift"] }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Population stability index of every feature</caption>
      <thead>
        <tr>
          <th scope="col">Feature</th>
          <th scope="col" className="is-num">PSI</th>
          <th scope="col">Reading</th>
        </tr>
      </thead>
      <tbody>
        {drift.map((item) => (
          <tr key={item.feature}>
            <th scope="row" className="num whitespace-normal break-words font-normal">{item.feature}</th>
            <td className="num is-num">{item.psi.toFixed(3)}</td>
            <td>{PSI_BAND_LABEL[psiBand(item.psi)]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** PSI of each feature, train split against the last test quarter, with the conventional cut points. */
export function DriftPanel({ drift }: { drift: ModelMetrics["drift"] }) {
  const ranked = [...drift].sort((a, b) => b.psi - a.psi);
  const shown = ranked.slice(0, SHOWN);
  const max = Math.max(PSI_MAJOR * 1.2, ...shown.map((item) => item.psi * 1.05));
  const headline = driftHeadline(drift);
  return (
    <SubSection
      id={ANCHOR.modelsDrift}
      title="Drift"
      note={`${PSI_MODERATE} and ${PSI_MAJOR} are conventional rules of thumb, not statistical tests: under ${PSI_MODERATE} is usually read as stable, ${PSI_MODERATE} to ${PSI_MAJOR} as a moderate shift and ${PSI_MAJOR} or more as a major one. The simulator shifts its fraud mix late in the test year, so some drift is built in by design.`}
    >
      <ChartFrame
        title={headline}
        subtitle={`The ${Math.min(SHOWN, ranked.length)} features with the largest shift, of ${ranked.length}. Population stability index (PSI) compares a feature's distribution in training with the last test quarter.`}
        source={
          <SourceLine kinds={["model", "simulated"]}>Drift figures from metrics_model.json. The table lists every feature.</SourceLine>
        }
        table={<DriftTable drift={ranked} />}
      >
        <ThresholdBars
          label="Population stability index by feature"
          rows={shown.map((item) => ({
            label: item.feature,
            value: item.psi,
            band: PSI_BAND_LABEL[psiBand(item.psi)],
          }))}
          max={max}
          thresholds={[
            { value: PSI_MODERATE, label: String(PSI_MODERATE) },
            { value: PSI_MAJOR, label: String(PSI_MAJOR) },
          ]}
          format={(value) => value.toFixed(2)}
        />
      </ChartFrame>
    </SubSection>
  );
}
