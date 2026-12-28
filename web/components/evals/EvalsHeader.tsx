import { PageHeader, type TitleCell } from "@/components/ui/PageHeader";
import type { ModelMetrics, Scorecard } from "@/lib/contracts";
import { formatDate, formatDateTime, formatInt } from "@/lib/format";

const NOT_AVAILABLE = <span className="text-ink-3">Not available</span>;

interface EvalsHeaderProps {
  scorecard: Scorecard | null;
  models: ModelMetrics | null;
}

/** Title block of the sheet: scope of what was evaluated, taken from the artifacts themselves. */
export function scopeCells({ scorecard, models }: EvalsHeaderProps): TitleCell[] {
  const test = models?.dataset.splits.test;
  return [
    {
      label: "Test split",
      value: test ? (
        <>
          {formatDate(test.from)} to {formatDate(test.to)}
          <span className="num block text-xs text-ink-3">{formatInt(test.n)} simulated claims</span>
        </>
      ) : (
        NOT_AVAILABLE
      ),
    },
    {
      label: "Cases evaluated",
      value: scorecard ? <span className="num">{formatInt(scorecard.casesEvaluated)}</span> : NOT_AVAILABLE,
    },
    {
      label: "Harness planner",
      value: scorecard ? (
        <>
          {scorecard.planner}
          {scorecard.model ? <span className="num block text-xs text-ink-3">{scorecard.model}</span> : null}
        </>
      ) : (
        NOT_AVAILABLE
      ),
    },
    {
      label: "Scorecard generated",
      value: scorecard ? <span className="num">{formatDateTime(scorecard.generatedAt)}</span> : NOT_AVAILABLE,
    },
    {
      // The metrics file carries a fixed stamp so a rebuild is byte-identical; it is not a run time.
      label: "Simulated data as of",
      value: models ? <span className="num">{formatDate(models.generatedAt)}</span> : NOT_AVAILABLE,
    },
  ];
}

export interface ReadingRule {
  readonly lead: string;
  readonly body: string;
}

type LeakageAudit = ModelMetrics["leakageAudit"];

const SIGNAL_RULE = "Some signal is an artefact of the simulator.";
const WORDING = "The planted fraud templates leave cues, so narratives carry information about the fraud label that real data would not.";
const IDS = "Entity ids (phone, email, bank account, vehicle)";

/** What the leak probes measured, in words. Without a stored audit no figure is quoted. */
function signalBody(audit: LeakageAudit): string {
  const auc = (probe: string): number | undefined => audit?.find((row) => row.probe === probe)?.auc;
  const ids = (audit ?? []).filter((row) => row.probe.startsWith("id_numeric:")).map((row) => row.auc);
  const narrative = auc("narrative_text");
  const documents = auc("documents_text");
  if (ids.length === 0 || narrative === undefined || documents === undefined) {
    return `${WORDING} ${IDS} are checked for the same leak by an audit that is not stored in this build.`;
  }
  return `${WORDING} Narrative text alone scores an AUC of ${narrative.toFixed(2)} and documents ${documents.toFixed(2)}, where 0.50 is a coin toss. ${IDS} were shuffled after an earlier leak: their numbers alone now score ${Math.min(...ids).toFixed(2)} to ${Math.max(...ids).toFixed(2)}.`;
}

export function readingRules(audit: LeakageAudit): readonly ReadingRule[] {
  return [
    {
      lead: "The simulator defines the fraud.",
      body: "Every fraud label comes from a pattern the simulator injected. Model scores show how well the stack finds those patterns, not how much fraud there is in the real world.",
    },
    { lead: SIGNAL_RULE, body: signalBody(audit) },
    {
      lead: "Ablations are not retrainings.",
      body: "Removing a tool leaves the model's related features in place, so a tool row is not an independent ablation. A masked row sets those features to a neutral value when scoring, without retraining the model, so it stresses the model rather than estimating one built without them.",
    },
    {
      lead: "Injection stability is a counterfactual, and the guard is a tripwire.",
      body: "Each injected case is compared with the same case with the exact injected text removed, with the pattern guard on and off, on wording the guard matches and on held-out wording it does not.",
    },
    {
      lead: "Check which artifacts produced the scorecard.",
      body: "A scorecard built from the test fixtures or the reference libraries tests the harness code and says nothing about the shipped model, sanctions index or statute corpus. A notice under the harness heading says so when that is the case.",
    },
    {
      lead: "A weak number is shown as weak, and an empty one as n/a.",
      body: "Any share under 0.5 carries the word weak in the table, not only a colour. A rate with nothing to divide by, such as recall over zero fraud cases, reads n/a and never 0% or 100%. Model figures are on the test split; calibration was fitted on the validation split.",
    },
  ];
}

function HonestyStrip({ audit }: { audit: LeakageAudit }) {
  return (
    <aside aria-label="How to read these numbers" className="page-frame mt-8">
      <div className="border-y border-ink py-4">
        <p className="label">How to read these numbers</p>
        <ul className="mt-3 grid gap-x-10 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
          {readingRules(audit).map((rule) => (
            <li key={rule.lead} className="max-w-[44ch] text-sm text-ink-2">
              <strong className="block font-serif text-md font-semibold text-ink">{rule.lead}</strong>
              {rule.body}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export function EvalsHeader(props: EvalsHeaderProps) {
  return (
    <>
      <PageHeader
        title="Evals"
        lede="How well the investigation harness and the detection models do on simulated claims, scored against the traps built into the simulator. These are benchmark numbers, not a forecast."
        cells={scopeCells(props)}
      />
      <HonestyStrip audit={props.models?.leakageAudit} />
    </>
  );
}
