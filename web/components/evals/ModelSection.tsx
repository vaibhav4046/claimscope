import { Provenance } from "@/components/ui/Provenance";
import type { ModelMetrics } from "@/lib/contracts";
import { formatDate, formatPercent, plural } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { CalibrationPlot } from "./CalibrationPlot";
import { ConformalPanel } from "./ConformalPanel";
import { CostCurve } from "./CostCurve";
import { DriftPanel } from "./DriftPanel";
import { EvalSection } from "./EvalSection";
import { FairnessTable } from "./FairnessTable";
import { HoldoutTable } from "./HoldoutTable";
import { ImportancePanel } from "./ImportancePanel";
import { ModelTable } from "./ModelTable";
import { PrCurves } from "./PrCurves";
import { TrapTable } from "./TrapTable";

/** Detection-model metrics: every figure here is on the test split of the simulated claims book. */
export function ModelSection({ metrics }: { metrics: ModelMetrics }) {
  const { dataset } = metrics;
  const test = dataset.splits.test;
  const testRange = `${formatDate(test.from)} to ${formatDate(test.to)}`;
  return (
    <EvalSection
      id={ANCHOR.models}
      title="Model metrics"
      caption={`All figures are on the test split, ${testRange}: ${plural(test.n, "simulated claim")}, ${formatPercent(test.fraudRate)} of them fraud, scored on ${plural(dataset.features, "feature")}. The simulator defines the fraud, so these scores measure how well each model finds injected patterns, not a real-world fraud rate.`}
      aside={
        <>
          <Provenance kind="model" source="detection stack" />
          <Provenance kind="simulated" source="claims" />
        </>
      }
    >
      <ModelTable models={metrics.models} baseRate={test.fraudRate} />
      <PrCurves curves={metrics.prCurves} baseRate={test.fraudRate} testRange={testRange} />
      <CalibrationPlot bins={metrics.calibration} testRange={testRange} />
      <CostCurve curve={metrics.costCurve} assumptions={metrics.costAssumptions} testRange={testRange} />
      <HoldoutTable rows={metrics.holdout} />
      <DriftPanel drift={metrics.drift} />
      <ConformalPanel conformal={metrics.conformal} />
      <FairnessTable rows={metrics.fairness} />
      <TrapTable traps={metrics.traps} />
      <ImportancePanel importance={metrics.featureImportance} />
    </EvalSection>
  );
}
