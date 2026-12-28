import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { BAND_COLOUR, BandMeter, ConformalTag } from "@/components/ui/RiskMarks";
import type { CaseSummary } from "@/lib/data";
import type { CaseSort } from "@/lib/data/case-list";
import { formatDate, formatGbp, formatProbability } from "@/lib/format";
import { CLAIM_TYPE_LABEL, scenarioLabel } from "@/lib/triage/labels";
import { sortedBy, triageHref, type TriageState } from "@/lib/triage/query";

const MAX_SCENARIO_TAGS = 3;

function SortHeader({ state, sort, children, numeric }: { state: TriageState; sort: CaseSort; children: string; numeric?: boolean }) {
  const active = state.sort === sort;
  const next = sortedBy(state, sort);
  const ariaSort = active ? (state.order === "asc" ? "ascending" : "descending") : "none";
  const nextWord = next.order === "asc" ? "ascending" : "descending";
  return (
    <th scope="col" aria-sort={ariaSort} className={numeric ? "is-num" : undefined}>
      <Link
        href={triageHref(next)}
        aria-label={`${children}, sort ${nextWord}`}
        className={`inline-flex items-center gap-1 text-inherit no-underline hover:text-ink ${active ? "text-ink" : ""}`}
      >
        {children}
        {active ? <Icon name={state.order === "asc" ? "sortUp" : "sortDown"} size={12} /> : null}
      </Link>
    </th>
  );
}

function Probability({ item }: { item: CaseSummary }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-12 bg-paper-2" aria-hidden="true">
        <span className="block h-full" style={{ width: `${Math.max(2, item.probability * 100)}%`, background: BAND_COLOUR[item.band] }} />
      </span>
      <span className="num">{formatProbability(item.probability)}</span>
    </span>
  );
}

function Scenarios({ codes }: { codes: readonly string[] }) {
  if (codes.length === 0) return <span className="text-ink-3">None fired</span>;
  const shown = codes.slice(0, MAX_SCENARIO_TAGS);
  const hidden = codes.length - shown.length;
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((code) => (
        <span key={code} className="tag">
          {scenarioLabel(code)}
        </span>
      ))}
      {hidden > 0 ? <span className="tag border-dashed" title={codes.slice(MAX_SCENARIO_TAGS).map(scenarioLabel).join(", ")}>+{hidden} more</span> : null}
    </span>
  );
}

export function CaseTable({ items, state }: { items: readonly CaseSummary[]; state: TriageState }) {
  return (
    <div role="region" aria-label="Ranked claims" tabIndex={0} className="overflow-x-auto">
      <table className="ledger min-w-[72rem]">
        <caption className="sr-only">
          Claims ranked by {state.sort.replace("_", " ")}, {state.order === "asc" ? "lowest" : "highest"} first
        </caption>
        <thead>
          <tr>
            <th scope="col" className="is-num">
              Rank
            </th>
            <SortHeader state={state} sort="id">
              Claim
            </SortHeader>
            <SortHeader state={state} sort="loss_date">
              Loss date
            </SortHeader>
            <SortHeader state={state} sort="risk">
              Probability
            </SortHeader>
            <th scope="col">Band</th>
            <th scope="col">Label</th>
            <SortHeader state={state} sort="expected_loss" numeric>
              Expected loss
            </SortHeader>
            <SortHeader state={state} sort="amount" numeric>
              Claimed
            </SortHeader>
            <th scope="col">Ring</th>
            <th scope="col">Key scenarios</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td className="is-num num text-ink-3">{item.rank}</td>
              <td>
                <Link href={`/case/${item.id}`} className="num font-medium">
                  {item.id}
                </Link>
                <span className="block text-xs text-ink-3">
                  {item.claimantName}, {CLAIM_TYPE_LABEL[item.claimType]}
                </span>
              </td>
              <td className="num whitespace-nowrap">{formatDate(item.lossDate)}</td>
              <td>
                <Probability item={item} />
              </td>
              <td>
                <BandMeter band={item.band} />
              </td>
              <td>
                <ConformalTag label={item.conformal} />
              </td>
              <td className="is-num num">{formatGbp(item.expectedLoss)}</td>
              <td className="is-num num">{formatGbp(item.amountClaimed)}</td>
              <td>
                {item.ringId ? (
                  <Link href={`/network?ring=${item.ringId}`} className="num whitespace-nowrap">
                    {item.ringId}
                  </Link>
                ) : (
                  <span className="text-ink-3">None</span>
                )}
              </td>
              <td>
                <Scenarios codes={item.firedScenarios} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
