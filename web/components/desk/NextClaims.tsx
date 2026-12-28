import Link from "next/link";
import { BandMeter } from "@/components/ui/RiskMarks";
import { getCase, listCases, type CaseSummary } from "@/lib/data";
import { formatGbp, formatProbability } from "@/lib/format";
import { CLAIM_TYPE_LABEL, scenarioLabel } from "@/lib/triage/labels";

const SHOWN = 8;
const MAX_REASONS = 3;

/** Why this claim is near the top, in the order an investigator would check it. */
function reasonsFor(item: CaseSummary): string[] {
  const screening = getCase(item.id)?.screening.decision;
  const names = item.firedScenarios.slice(0, MAX_REASONS).map(scenarioLabel);
  const hidden = item.firedScenarios.length - names.length;
  return [
    ...(screening === "hit" ? ["Payee matches a sanctions entry"] : screening === "review" ? ["Payee name needs checking"] : []),
    ...(item.ringId === null ? [] : [`In ${item.ringId}`]),
    ...names,
    ...(hidden > 0 ? [`${hidden} more`] : []),
  ];
}

function Row({ item }: { item: CaseSummary }) {
  const reasons = reasonsFor(item);
  return (
    <li className="grid gap-x-8 gap-y-2 py-4 md:grid-cols-[14rem_11rem_minmax(0,1fr)_7rem]">
      <div>
        <Link href={`/case/${item.id}`} className="num font-medium">
          {item.id}
        </Link>
        <p className="mt-0.5 text-xs text-ink-3">
          {item.claimantName}, {CLAIM_TYPE_LABEL[item.claimType]}
        </p>
      </div>
      <div className="flex items-center gap-3 md:block">
        <BandMeter band={item.band} />
        <p className="text-xs text-ink-3 md:mt-1">
          <span className="num text-ink">{formatProbability(item.probability)}</span> fraud probability
        </p>
      </div>
      <ul aria-label={`Why ${item.id} is listed`} className="flex flex-wrap content-start gap-1">
        {reasons.length === 0 ? <li className="text-sm text-ink-3">Model score only; no scenario fired.</li> : null}
        {reasons.map((reason) => (
          <li key={reason} className="tag">
            {reason}
          </li>
        ))}
      </ul>
      <p className="num text-sm text-ink md:text-end">
        <span className="sr-only">Claimed: </span>
        {formatGbp(item.amountClaimed)}
      </p>
    </li>
  );
}

export function NextClaims() {
  const { items } = listCases({ split: "test", sort: "risk", order: "desc", limit: SHOWN });
  return (
    <ol aria-label="Claims to open next" className="divide-y divide-rule border-y border-rule">
      {items.map((item) => (
        <Row key={item.id} item={item} />
      ))}
    </ol>
  );
}
