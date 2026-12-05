import type { ModelMetrics } from "@/lib/contracts";
import { trapHeadline } from "@/lib/evals/headlines";
import { deltaPoints, formatDeltaPoints } from "@/lib/evals/metric-rules";
import { formatInt, formatPercent, humanise } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";

function TrapRow({ trap }: { trap: ModelMetrics["traps"][number] }) {
  return (
    <tr>
      <th scope="row" className="whitespace-normal font-medium text-ink">
        {humanise(trap.trap)}
      </th>
      <td className="num is-num">{formatInt(trap.n)}</td>
      <td className="num is-num">{formatPercent(trap.flaggedShare)}</td>
      <td className="num is-num">{formatPercent(trap.fraudRate)}</td>
      <td className="num is-num">{formatDeltaPoints(deltaPoints(trap.flaggedShare, trap.fraudRate))}</td>
      <td className="min-w-[18rem] max-w-[52ch] text-ink-2">{trap.note}</td>
    </tr>
  );
}

/** How the model treats each trap cohort: honest claims that look risky should not be flagged. */
export function TrapTable({ traps }: { traps: ModelMetrics["traps"] }) {
  return (
    <SubSection
      id={ANCHOR.modelsTraps}
      title="Trap behaviour"
      lead={trapHeadline(traps)}
      note="Flagged share is the share of the cohort's claims the model flagged. Where the fraud rate is zero, every flag is a false alarm. The last numeric column is flagged share minus fraud rate in percentage points (pp): positive means more flags than fraud, negative means fraud that went unflagged."
    >
      <TableScroll label="Model behaviour on each trap cohort">
        <table className="ledger min-w-[48rem]">
          <caption className="sr-only">Claims, flagged share and fraud rate for each trap cohort</caption>
          <thead>
            <tr>
              <th scope="col">Trap</th>
              <th scope="col" className="is-num">Claims</th>
              <th scope="col" className="is-num">Flagged share</th>
              <th scope="col" className="is-num">Fraud rate</th>
              <th scope="col" className="is-num whitespace-normal">Flagged minus fraud</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {traps.map((trap) => (
              <TrapRow key={trap.trap} trap={trap} />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
