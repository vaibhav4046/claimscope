import { formatDateTime, formatInt, formatPercent, humanise } from "@/lib/format";
import type { QualityReport } from "@/lib/quality/report";
import { ANCHOR } from "./anchors";
import { EvalSection, SubSection, TableScroll } from "./EvalSection";

interface Estimate {
  value: number;
  low: number;
  high: number;
}

const interval = (e: Estimate): string => `${formatPercent(e.value)} (${formatPercent(e.low)} to ${formatPercent(e.high)})`;

const DECISIONS = [
  ["accuracy", "Recommendation is an acceptable action"],
  ["referralPrecision", "Referrals that were fraud"],
  ["referralRecall", "Fraud that was referred"],
  ["firmShare", "Claims given a firm answer (pay or refer)"],
  ["firmAccuracy", "Firm answers that were acceptable"],
  ["honestReferred", "Honest claims referred (lower is better)"],
] as const;

const SEARCH = [
  ["recallAt1", "Gold statute first"],
  ["recallAt5", "Gold statute in the top five"],
  ["mrr", "Mean reciprocal rank"],
  ["ndcgAt5", "nDCG at five"],
  ["rejectedOutOfScope", "Off-topic questions refused"],
  ["answeredAnswerable", "Real questions answered"],
] as const;

function Compare({ rows, plain }: { rows: ReadonlyArray<readonly [string, Estimate, Estimate]>; plain: string }) {
  return (
    <table className="ledger min-w-[40rem]">
      <thead>
        <tr>
          <th scope="col">Measure</th>
          <th scope="col" className="is-num">
            ClaimScope (95% interval)
          </th>
          <th scope="col" className="is-num">
            {plain}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, system, baseline]) => (
          <tr key={label}>
            <td>{label}</td>
            <td className="is-num num">{interval(system)}</td>
            <td className="is-num num text-ink-3">{interval(baseline)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function QualitySection({ quality }: { quality: QualityReport }) {
  const { harness, retrieval, faithfulness, feedback } = quality;
  const held = retrieval.heldOut;
  return (
    <EvalSection
      id={ANCHOR.quality}
      title="Quality gate"
      caption={`What the eval gate in CI measured on ${formatDateTime(quality.generatedAt)}, each measure beside a plain baseline. Claims are simulated.`}
    >
      <SubSection id={ANCHOR.qualityDecisions} title={`Decisions on ${formatInt(harness.cases)} test claims`}>
        <TableScroll label="Decision measures">
          <Compare rows={DECISIONS.map(([key, label]) => [label, harness.system[key], harness.baseline[key]] as const)} plain="Model band only" />
        </TableScroll>
      </SubSection>
      <SubSection
        id={ANCHOR.qualitySearch}
        title={`Statute search on ${formatInt(held.system.answerable + held.system.outOfScope)} held-out questions`}
        note="Every retrieval setting was chosen on the other questions. The gate checks those; these are reported, not gated."
      >
        <TableScroll label="Statute search measures">
          <Compare rows={SEARCH.map(([key, label]) => [label, held.system[key], held.baseline[key]] as const)} plain="Plain BM25" />
        </TableScroll>
      </SubSection>
      <SubSection
        id={ANCHOR.qualityFaithful}
        title="Unfaithful reports caught"
        note={`Real reports, corrupted one way at a time. Untouched reports rejected: ${faithfulness.verifierFalseAlarms} by the verifier and ${faithfulness.baselineFalseAlarms} by the existence check, of ${faithfulness.reports}.`}
      >
        <TableScroll label="Corrupted reports caught">
          <table className="ledger min-w-[34rem]">
            <thead>
              <tr>
                <th scope="col">Corruption</th>
                <th scope="col" className="is-num">
                  Reports
                </th>
                <th scope="col" className="is-num">
                  Verifier caught
                </th>
                <th scope="col" className="is-num">
                  Existence check caught
                </th>
              </tr>
            </thead>
            <tbody>
              {faithfulness.rows.map((row) => (
                <tr key={row.mutation}>
                  <td>{humanise(row.mutation)}</td>
                  <td className="is-num num">{formatInt(row.reports)}</td>
                  <td className="is-num num">{formatInt(row.verifierCaught)}</td>
                  <td className="is-num num text-ink-3">{formatInt(row.baselineCaught)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="mt-3 text-sm text-ink-2">
          Reviewed corrections the harness now satisfies: {formatInt(feedback.satisfied)} of {formatInt(feedback.cases)}.
        </p>
      </SubSection>
    </EvalSection>
  );
}
