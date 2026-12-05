import type { Ring } from "@/lib/contracts/rings";
import { Stat, StatList } from "@/components/ui/Stat";
import { formatGbp, formatInt } from "@/lib/format";
import { LinkLine } from "./GraphParts";
import { groupLinkSummary, STRENGTH_COPY } from "./ring-kinds";

/** Size, money, score and the shared items grouped by how strongly they tie the claims together. */
export function RingSummary({ ring }: { ring: Ring }) {
  const groups = groupLinkSummary(ring.linkSummary);
  return (
    <div>
      <StatList className="grid-cols-2">
        <Stat label="Claims" value={formatInt(ring.size)} />
        <Stat label="Total claimed" value={formatGbp(ring.totalClaimed)} />
        <div className="col-span-2 border-b border-rule-strong pb-3">
          <dt className="label">Ring score</dt>
          <dd className="mt-1">
            <span className="num text-2xl font-medium leading-none text-ink">{ring.score.toFixed(2)}</span>
            <span className="mt-2 block h-2 bg-paper-2" aria-hidden="true">
              <span className="block h-full bg-data" style={{ width: `${(ring.score * 100).toFixed(1)}%` }} />
            </span>
            <span className="mt-1.5 block text-xs text-ink-3">Aggregates the risk of the member claims, 0 to 1. A score, not a verdict.</span>
          </dd>
        </div>
      </StatList>

      <h3 className="label mt-6">Shared items by strength</h3>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        {groups.map((group) => (
          <li key={group.strength} className="py-2.5">
            <div className="flex items-center gap-3">
              <svg width="36" height="12" viewBox="0 0 36 12" aria-hidden="true" focusable="false" className="shrink-0">
                <LinkLine strength={group.strength} x1={1} y1={6} x2={35} y2={6} />
              </svg>
              <p className="text-sm font-medium text-ink">
                {STRENGTH_COPY[group.strength].title}
                <span className="num ml-2 font-normal text-ink-3">{formatInt(group.total)}</span>
              </p>
            </div>
            {group.items.length > 0 ? (
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-[3.25rem] text-sm text-ink-2">
                {group.items.map((item) => (
                  <li key={item.kind}>
                    {item.name} <span className="num text-ink">{formatInt(item.count)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 pl-[3.25rem] text-sm text-ink-3">None shared</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
