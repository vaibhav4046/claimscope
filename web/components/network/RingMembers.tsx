import Link from "next/link";
import type { NodeKind } from "@/lib/contracts/common";
import { formatDate, formatGbp, formatInt } from "@/lib/format";
import { KIND_NAME } from "./ring-kinds";

export interface MemberRow {
  claimId: string;
  /** Kinds of shared item the claim is attached to, strongest tier first. */
  sharedKinds: readonly NodeKind[];
  /** Filled in from the case loader when it is cheap, otherwise null. */
  amountClaimed: number | null;
  lossDate: string | null;
}

/**
 * The claims of one ring. A ring lists every member, but only sampled claims have a case file, so a
 * row without case facts has no link. Amounts and loss dates appear only when at least one row has them.
 */
export function RingMembers({ ringId, rows }: { ringId: string; rows: readonly MemberRow[] }) {
  const hasAmount = rows.some((row) => row.amountClaimed !== null);
  const hasDate = rows.some((row) => row.lossDate !== null);
  return (
    <div className="max-h-[28rem] overflow-auto border-b border-rule" tabIndex={0} role="region" aria-label={`Claims in ${ringId}`}>
      <table className="ledger">
        <caption className="sr-only">
          {formatInt(rows.length)} claims in {ringId}, with the shared items each one is attached to
        </caption>
        <thead className="sticky top-0">
          <tr>
            <th scope="col">Claim</th>
            <th scope="col">Attached to</th>
            {hasAmount ? (
              <th scope="col" className="is-num">
                Claimed
              </th>
            ) : null}
            {hasDate ? <th scope="col">Loss date</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.claimId}>
              <td>
                {row.amountClaimed === null ? (
                  <>
                    <span className="num">{row.claimId}</span> <span className="text-ink-3">no case file</span>
                  </>
                ) : (
                  <Link href={`/case/${row.claimId}`} className="num">
                    {row.claimId}
                  </Link>
                )}
              </td>
              <td className="text-ink-2">
                {row.sharedKinds.length > 0
                  ? row.sharedKinds.map((kind) => KIND_NAME[kind].toLowerCase()).join(", ")
                  : "No shared item in this view"}
              </td>
              {hasAmount ? (
                <td className="is-num num">{row.amountClaimed === null ? "-" : formatGbp(row.amountClaimed)}</td>
              ) : null}
              {hasDate ? <td className="num whitespace-nowrap">{row.lossDate === null ? "-" : formatDate(row.lossDate)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
