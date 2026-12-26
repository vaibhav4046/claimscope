import type { AmlMetrics, LawMetrics, ModelMetrics } from "@/lib/contracts";
import type { EvalScorecard } from "@/lib/harness/eval/scorecard";
import type { QualityReport } from "@/lib/quality/report";
import { ANCHOR } from "./anchors";
import { AmlSection } from "./AmlSection";
import { EvalsHeader } from "./EvalsHeader";
import { HarnessSection } from "./HarnessSection";
import { LawSection } from "./LawSection";
import { ModelSection } from "./ModelSection";
import { OnThisPage, OnThisPageCompact } from "./OnThisPage";
import { QualitySection } from "./QualitySection";
import { Unavailable } from "./Unavailable";

export interface EvalsBodyProps {
  /** Each artifact is null when it could not be loaded; its section then explains how to rebuild it. */
  scorecard: EvalScorecard | null;
  models: ModelMetrics | null;
  aml: AmlMetrics | null;
  law: LawMetrics | null;
  quality?: QualityReport | null;
}

/** The whole Evals sheet from already-loaded data, so it can be rendered without the data layer. */
export function EvalsBody({ scorecard, models, aml, law, quality = null }: EvalsBodyProps) {
  return (
    <>
      <EvalsHeader scorecard={scorecard} models={models} />
      <div className="page-frame mt-12 grid gap-x-12 pb-24 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <OnThisPage />
        <div className="min-w-0">
          <OnThisPageCompact />
          {scorecard ? (
            <HarnessSection scorecard={scorecard} />
          ) : (
            <Unavailable id={ANCHOR.harness} title="Harness scorecard" what="The harness scorecard" artifact="web/data/scorecard.json" command="pnpm eval" folder="web" />
          )}
          {models ? (
            <ModelSection metrics={models} />
          ) : (
            <Unavailable id={ANCHOR.models} title="Model metrics" what="The model metrics" artifact="web/data/metrics_model.json" command="uv run python -m claimscope.models" folder="pipeline" />
          )}
          {aml ? (
            <AmlSection metrics={aml} />
          ) : (
            <Unavailable id={ANCHOR.aml} title="AML screening" what="The AML screening metrics" artifact="web/data/metrics_aml.json" command="uv run python -m claimscope.aml" folder="pipeline" />
          )}
          {law ? (
            <LawSection metrics={law} />
          ) : (
            <Unavailable id={ANCHOR.law} title="Law retrieval" what="The law retrieval metrics" artifact="web/data/metrics_law.json" command="uv run python -m claimscope.law" folder="pipeline" />
          )}
          {quality ? (
            <QualitySection quality={quality} />
          ) : (
            <Unavailable id={ANCHOR.quality} title="Quality gate" what="The eval gate report" artifact="web/data/quality.json" command="pnpm eval:gate --write" folder="web" />
          )}
        </div>
      </div>
    </>
  );
}
