import type { GroupStats } from "@/lib/contracts";
import { ablationHeadline } from "@/lib/evals/headlines";
import { ablationLabel, deltaPoints, measureValue } from "@/lib/evals/metric-rules";
import type { EvalScorecard, GroupSupport } from "@/lib/harness/eval/scorecard";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";
import { DeltaText, ShareValue } from "./Share";

const KEY_METRICS = [
  { key: "decisionAccuracy", label: "Decision accuracy" },
  { key: "referralPrecision", label: "Referral precision" },
  { key: "referralRecall", label: "Referral recall" },
  { key: "evidenceRecall", label: "Evidence recall" },
] as const;

interface VariantRowProps {
  name: string;
  description: string;
  stats: GroupStats;
  support: GroupSupport | undefined;
  /** The full harness, which the variant's deltas are measured against. Omitted on its own row. */
  baseline?: { stats: GroupStats; support: GroupSupport | undefined };
}

/** A delta needs a value on both sides: an n/a has no change to report. */
function Cell({ metric, row }: { metric: (typeof KEY_METRICS)[number]["key"]; row: VariantRowProps }) {
  const value = measureValue(metric, row.stats, row.support);
  const base = row.baseline === undefined ? null : measureValue(metric, row.baseline.stats, row.baseline.support);
  return (
    <td className="is-num">
      <ShareValue value={value} />
      {value !== null && base !== null ? <DeltaText points={deltaPoints(value, base)} /> : null}
    </td>
  );
}

function VariantRow(props: VariantRowProps) {
  return (
    <tr>
      <th scope="row" className="min-w-[14rem] whitespace-normal font-medium text-ink">
        {ablationLabel(props.name)}
        <span className="mt-0.5 block max-w-[40ch] text-sm font-normal text-ink-2">{props.description}</span>
      </th>
      {KEY_METRICS.map(({ key }) => (
        <Cell key={key} metric={key} row={props} />
      ))}
    </tr>
  );
}

interface AblationTableProps {
  overall: GroupStats;
  overallSupport: GroupSupport | undefined;
  ablations: EvalScorecard["ablations"];
}

/**
 * Each row removes a tool or masks features and shows what that did on the same cases. None of
 * these is a retraining, and a tool ablation does not remove what the model already sees.
 */
export function AblationTable({ overall, overallSupport, ablations }: AblationTableProps) {
  const baseline = { stats: overall, support: overallSupport };
  return (
    <SubSection
      id={ANCHOR.harnessAblations}
      title="Ablations"
      lead={ablationHeadline(overall, ablations)}
      note={
        <>
          <p>
            Deltas are percentage points (pp) against the full harness on the same cases. A positive delta means the
            variant did better than the full harness.
          </p>
          <p className="mt-2">
            These are not independent ablations. Removing a tool leaves the related features in the model&rsquo;s input
            (shared-contact counts, the collision lookup, narrative similarity, the rule outputs), so a tool row shows
            what the tool adds as a separate signal, not what its information is worth. A masked row also sets those
            features to a neutral value when the model scores. The model is not retrained, so it scores inputs it never
            saw in training: a masked row is a stress test of how much the model leans on those features, not an
            estimate of a model built without them. Score only is the model alone, with no verifier.
          </p>
        </>
      }
    >
      <TableScroll label="Ablations against the full harness">
        <table className="ledger min-w-[44rem]">
          <caption className="sr-only">Harness variants with one part removed or masked, compared with the full harness</caption>
          <thead>
            <tr>
              <th scope="col">Variant</th>
              {KEY_METRICS.map(({ key, label }) => (
                <th key={key} scope="col" className="is-num whitespace-normal align-bottom">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <VariantRow name="Full harness" description="Every tool and guardrail enabled." stats={overall} support={overallSupport} />
            {ablations.map((ablation) => (
              <VariantRow
                key={ablation.name}
                name={ablation.name}
                description={ablation.description}
                stats={ablation.overall}
                support={ablation.support}
                baseline={baseline}
              />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
