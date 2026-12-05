import Link from "next/link";
import { EmptyState } from "@/components/ui/States";
import type { Scorecard } from "@/lib/contracts";
import { actionLabel } from "@/lib/evals/metric-rules";
import { humanise, plural } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";

type Failure = Scorecard["failures"][number];

function FailureRow({ failure }: { failure: Failure }) {
  return (
    <tr>
      <td>
        <Link href={`/case/${failure.caseId}`} className="num">
          {failure.caseId}
        </Link>
      </td>
      <td>{failure.trap ? humanise(failure.trap) : <span className="text-ink-3">None</span>}</td>
      <td>
        <span className="flex flex-wrap gap-1">
          {failure.expected.map((action) => (
            <span key={action} className="tag">
              {actionLabel(action)}
            </span>
          ))}
        </span>
      </td>
      <td>
        <span className="tag border-ink font-semibold text-ink">{actionLabel(failure.got)}</span>
      </td>
      <td className="min-w-[18rem] max-w-[52ch] text-ink-2">{failure.why}</td>
    </tr>
  );
}

/** Cases where the recommendation fell outside the acceptable set, each linked to its case file. */
export function FailureList({ failures }: { failures: Scorecard["failures"] }) {
  return (
    <SubSection
      id={ANCHOR.harnessFailures}
      title="Worst failures"
      lead={failures.length === 0 ? undefined : `${plural(failures.length, "case")} where the recommendation fell outside the acceptable set.`}
      note="Open a case to read the trace and the report the harness produced for it."
    >
      {failures.length === 0 ? (
        <EmptyState title="The scorecard lists no failures">
          Every evaluated case ended inside its acceptable set, or the run did not record failures.
        </EmptyState>
      ) : (
        <TableScroll label="Worst failures of the harness">
          <table className="ledger min-w-[52rem]">
            <caption className="sr-only">Cases where the harness recommendation was outside the acceptable set</caption>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Trap</th>
                <th scope="col">Expected one of</th>
                <th scope="col">Got</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {failures.map((failure, index) => (
                <FailureRow key={`${failure.caseId}-${index}`} failure={failure} />
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </SubSection>
  );
}
