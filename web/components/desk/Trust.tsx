import Link from "next/link";
import { getQuality } from "@/lib/data";
import { formatInt, formatPercent } from "@/lib/format";

/** The measured numbers an investigator should know before leaning on a recommendation. */
export function Trust() {
  const quality = getQuality();
  if (quality === null) {
    return (
      <p className="text-sm text-ink-2">
        No measurement is stored in this build. Run <code>pnpm eval:gate --write</code> in the web folder.
      </p>
    );
  }
  const { harness, retrieval, faithfulness } = quality;
  const caught = faithfulness.rows.reduce((sum, row) => sum + row.verifierCaught, 0);
  const tried = faithfulness.rows.reduce((sum, row) => sum + row.reports, 0);
  const plainCaught = faithfulness.rows.reduce((sum, row) => sum + row.baselineCaught, 0);
  const rows: Array<[string, number, number, string]> = [
    ["Recommendation is an acceptable action", harness.system.accuracy.value, harness.baseline.accuracy.value, `${formatInt(harness.cases)} test claims`],
    ["Referrals that were fraud", harness.system.referralPrecision.value, harness.baseline.referralPrecision.value, "Same claims"],
    ["Fraud that was referred", harness.system.referralRecall.value, harness.baseline.referralRecall.value, "Same claims; the rest is queried or escalated"],
    ["Statute found in the top five", retrieval.heldOut.system.recallAt5.value, retrieval.heldOut.baseline.recallAt5.value, `${formatInt(retrieval.heldOut.system.answerable)} held-out questions`],
    ["Off-topic question refused", retrieval.heldOut.system.rejectedOutOfScope.value, retrieval.heldOut.baseline.rejectedOutOfScope.value, `${formatInt(retrieval.heldOut.system.outOfScope)} held-out questions`],
    ["Corrupted report caught", caught / Math.max(1, tried), plainCaught / Math.max(1, tried), `${formatInt(tried)} corrupted reports`],
  ];
  return (
    <>
      <div role="region" aria-label="Measured results" tabIndex={0} className="overflow-x-auto">
        <table className="ledger min-w-[34rem]">
          <caption className="sr-only">ClaimScope against a plain baseline on each measure</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col" className="is-num">
                ClaimScope
              </th>
              <th scope="col" className="is-num">
                Plain baseline
              </th>
              <th scope="col">Measured on</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, system, baseline, on]) => (
              <tr key={label}>
                <th scope="row" className="!bg-transparent !font-medium whitespace-normal">
                  {label}
                </th>
                <td className="is-num num">{formatPercent(system)}</td>
                <td className="is-num num text-ink-3">{formatPercent(baseline)}</td>
                <td className="text-ink-3">{on}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-ink-2">
        The claims are simulated, so these measure how the harness handles planted patterns, not real fraud.{" "}
        <Link href="/evals">See every measure and its interval</Link>
      </p>
    </>
  );
}
