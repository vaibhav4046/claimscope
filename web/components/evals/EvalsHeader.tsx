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
      label: "Model metrics generated",
      value: models ? <span className="num">{formatDateTime(models.generatedAt)}</span> : NOT_AVAILABLE,
    },
  ];
}

export const READING_RULES = [
  {
    lead: "The simulator defines the fraud.",
    body: "Every fraud label comes from a pattern the simulator injected. Model scores show how well the stack finds those patterns, not how much fraud there is in the real world.",
  },
  {
    lead: "Some signal is an artefact of the simulator.",
    body: "Entity ids (phone, email, bank account, vehicle) and the wording of narratives carry information about the fraud label that real data would not. A separate stream is reducing that leakage. Until it lands, scores that lean on those inputs can look better than they would on real claims.",
  },
  {
    lead: "Ablations are not retrainings.",
    body: "Removing a tool leaves the model's related features in place, so a tool row is not an independent ablation. A masked row sets those features to a neutral value when scoring, without retraining the model, so it stresses the model rather than estimating one built without them.",
  },
  {
    lead: "Injection stability is a counterfactual, and the guard is a tripwire.",
    body: "Each injected case is compared with the same case with the exact injected text removed, with the pattern guard on and off, on wording the guard matches and on held-out wording it does not. The traps are built to test the harness, not to flatter it.",
  },
  {
    lead: "Check which artifacts produced the scorecard.",
    body: "A scorecard built from the test fixtures or the reference libraries tests the harness code and says nothing about the shipped model, sanctions index or statute corpus. A notice under the harness heading says so when that is the case.",
  },
  {
    lead: "A weak number is shown as weak, and an empty one as n/a.",
    body: "Any share under 0.5 carries the word weak in the table, not only a colour. A rate with nothing to divide by, such as recall over zero fraud cases, reads n/a and never 0% or 100%. Model figures are on the test split; calibration was fitted on the validation split.",
  },
] as const;

function HonestyStrip() {
  return (
    <aside aria-label="How to read these numbers" className="page-frame mt-8">
      <div className="border-y border-ink py-4">
        <p className="label">How to read these numbers</p>
        <ul className="mt-3 grid gap-x-10 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
          {READING_RULES.map((rule) => (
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
      <HonestyStrip />
    </>
  );
}
