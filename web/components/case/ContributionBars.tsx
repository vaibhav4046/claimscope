import type { Contribution } from "@/lib/contracts";
import { Icon } from "@/components/ui/Icon";
import { formatFeatureValue, formatSigned, layoutContributions, type ContributionRow } from "./contributionLayout";

/**
 * Diverging bars from a zero axis: right of the axis raises the risk score (signal), left lowers
 * it (data). Direction is stated in words for assistive technology and in the column header, so
 * colour is never the only carrier. No hooks, so it renders on the server as well.
 */

const COLUMNS = "@md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_4rem_4.5rem]";

function DirectionBar({ row }: { row: ContributionRow }) {
  const style = { width: `${row.widthPercent}%` };
  return (
    <span aria-hidden="true" className="relative block h-3 bg-paper-2">
      {row.direction === "raises" ? <span className="absolute inset-y-0 left-1/2 bg-signal" style={style} /> : null}
      {row.direction === "lowers" ? <span className="absolute inset-y-0 right-1/2 bg-data" style={style} /> : null}
      <span className="absolute -inset-y-[3px] left-1/2 w-px bg-ink-3" />
    </span>
  );
}

function ContributionLine({ row }: { row: ContributionRow }) {
  const effect = row.direction === "raises" ? "raises risk" : row.direction === "lowers" ? "lowers risk" : "no effect";
  return (
    <li className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 text-sm ${COLUMNS}`}>
      <span className="min-w-0 break-words text-ink @md:order-1">{row.label}</span>
      <span className="col-span-3 row-start-2 @md:order-2 @md:col-span-1 @md:row-start-auto">
        <DirectionBar row={row} />
      </span>
      <span className="num text-end text-ink-2 @md:order-3">
        <span className="sr-only">Value </span>
        {formatFeatureValue(row.value)}
      </span>
      <span className="num text-end font-medium text-ink @md:order-4">
        <span className="sr-only">Contribution </span>
        {formatSigned(row.contribution)}
        <span className="sr-only">, {effect}</span>
      </span>
    </li>
  );
}

function AxisLegend() {
  return (
    <div aria-hidden="true" className={`grid grid-cols-1 gap-x-3 pb-2 text-xs text-ink-3 ${COLUMNS}`}>
      <span className="hidden @md:block">Feature</span>
      <span className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1">
          <Icon name="arrow" size={12} className="rotate-180" />
          Lowers risk
        </span>
        <span className="inline-flex items-center gap-1">
          Raises risk
          <Icon name="arrow" size={12} />
        </span>
      </span>
      <span className="hidden text-end @md:block">Value</span>
      <span className="hidden text-end @md:block">Effect</span>
    </div>
  );
}

interface ContributionBarsProps {
  contributions: readonly Contribution[];
  /** Accessible name for the list. */
  label?: string;
}

export function ContributionBars({ contributions, label = "Feature contributions to the risk score" }: ContributionBarsProps) {
  const rows = layoutContributions(contributions);
  return (
    <div className="@container">
      <AxisLegend />
      <ul aria-label={label} className="space-y-3 @md:space-y-2">
        {rows.map((row) => (
          <ContributionLine key={row.feature} row={row} />
        ))}
      </ul>
      <p className="mt-3 border-t border-rule pt-2 text-xs text-ink-3">
        Contribution to the log-odds score; they sum with the bias to the raw score
      </p>
    </div>
  );
}
