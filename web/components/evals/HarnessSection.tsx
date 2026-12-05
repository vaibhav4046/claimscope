import { ConfusionMatrix } from "@/components/charts/ConfusionMatrix";
import { EmptyState } from "@/components/ui/States";
import { Provenance } from "@/components/ui/Provenance";
import type { Scorecard } from "@/lib/contracts";
import { confusionHeadline } from "@/lib/evals/headlines";
import { confusionRows } from "@/lib/evals/metric-rules";
import type { EvalScorecard } from "@/lib/harness/eval/scorecard";
import { AblationTable } from "./AblationTable";
import { ANCHOR } from "./anchors";
import { CohortTable } from "./CohortTable";
import { EvalSection, SubSection } from "./EvalSection";
import { FailureList } from "./FailureList";
import { HarnessOverall } from "./HarnessOverall";
import { InjectionPanel } from "./InjectionPanel";
import { RunNotice } from "./RunNotice";

function Confusion({ confusion }: { confusion: Scorecard["confusion"] }) {
  const { actions, rows } = confusionRows(confusion);
  return (
    <SubSection
      id={ANCHOR.harnessConfusion}
      title="Confusion matrix"
      lead={confusionHeadline(rows)}
      note="Rows are the ground truth the simulator knows; columns are what the harness recommended. SIU is the special investigation unit. The harness never pays or declines: a person approves every outcome."
    >
      {rows.length === 0 ? (
        <EmptyState title="No confusion counts in the scorecard" />
      ) : (
        <ConfusionMatrix actions={actions} rows={rows} label="Ground truth by recommended action, counts of cases" />
      )}
    </SubSection>
  );
}

function Injection({ report }: { report: EvalScorecard["injection"] }) {
  if (report !== undefined) return <InjectionPanel report={report} />;
  return (
    <SubSection id={ANCHOR.harnessInjection} title="Injection stability">
      <EmptyState title="This scorecard has no injection measurement">
        Re-run <code>pnpm eval</code> to write it. Until then injection stability is not measured, and the page shows no
        number for it.
      </EmptyState>
    </SubSection>
  );
}

/** Harness scorecard: overall ledger, per-cohort table, ablations, injection stability, confusion matrix and failures. */
export function HarnessSection({ scorecard }: { scorecard: EvalScorecard }) {
  const overall = scorecard.groups["overall"];
  const overallSupport = scorecard.support?.["overall"];
  return (
    <EvalSection
      id={ANCHOR.harness}
      title="Harness scorecard"
      caption="Each case is a simulated claim with a known answer. A planner chooses which checks to run, and a fixed policy turns the evidence into one of four recommendations: pay, request information, refer to the special investigation unit or escalate to a person. It is scored on whether that recommendation is acceptable for the case, whether the tools the case needed were called, and whether the numbers, dates and ids in its findings trace to the evidence they cite."
      aside={
        <>
          <Provenance kind="model" source="harness run" />
          <Provenance kind="simulated" source="claims and traps" />
        </>
      }
    >
      <RunNotice run={scorecard.run} />
      {overall ? (
        <HarnessOverall overall={overall} support={overallSupport} />
      ) : (
        <EmptyState title="The scorecard has no overall group">Re-run the evaluation to write it.</EmptyState>
      )}
      <CohortTable groups={scorecard.groups} support={scorecard.support} />
      {overall ? <AblationTable overall={overall} overallSupport={overallSupport} ablations={scorecard.ablations} /> : null}
      <Injection report={scorecard.injection} />
      <Confusion confusion={scorecard.confusion} />
      <FailureList failures={scorecard.failures} />
    </EvalSection>
  );
}
