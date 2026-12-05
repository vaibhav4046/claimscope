import Link from "next/link";
import type { ReactNode } from "react";
import type { Stats19Summary } from "@/lib/contracts";
import { Stat, StatList } from "@/components/ui/Stat";
import { formatInt, formatPercent } from "@/lib/format";
import { formatYearRange, summariseHexes, summariseYears, type YearsSummary } from "@/lib/overview/derive";

/*
 * The ledger beside the map: headline numbers of the real STATS19 collisions, then a year table.
 * Importers: CollisionSheet.tsx. Input: Stats19Summary.
 */
function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-2">
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="num text-base text-ink">{value}</dd>
    </div>
  );
}

function YearTable({ lines }: { lines: YearsSummary["lines"] }) {
  return (
    <div className="mt-7 overflow-x-auto" tabIndex={0} role="region" aria-label="Collisions by year and severity">
      <table className="ledger">
        <caption className="label pb-1.5">Collisions by year</caption>
        <thead>
          <tr>
            <th scope="col">Year</th>
            <th scope="col" className="is-num">
              Collisions
            </th>
            <th scope="col" className="is-num">
              Fatal
            </th>
            <th scope="col" className="is-num">
              Fatal or serious
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.year}>
              <th scope="row" className="num bg-transparent! font-normal!">
                {line.year}
              </th>
              <td className="num is-num">{formatInt(line.total)}</td>
              <td className="num is-num">{formatInt(line.fatal)}</td>
              <td className="num is-num">{formatPercent(line.killedOrSeriousShare)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CollisionLedger({ stats }: { stats: Stats19Summary }) {
  const years = summariseYears(stats.bySeverityYear);
  const cells = summariseHexes(stats.hexes);
  const period = formatYearRange(stats.years);
  return (
    <div>
      <p className="label">Headline numbers, {period}</p>
      <StatList className="mt-3">
        <Stat
          size="large"
          label="Collisions recorded by police"
          value={formatInt(stats.totals.collisions)}
          note={`${formatInt(Math.round(years.perDay))} a day on average`}
        />
      </StatList>
      <dl>
        <Row label="Vehicles involved" value={formatInt(stats.totals.vehicles)} />
        <Row label="Casualties" value={formatInt(stats.totals.casualties)} />
        <Row label="Collisions with a death or serious injury" value={formatPercent(years.killedOrSeriousShare)} />
        <Row label="Fatal collisions" value={formatInt(years.fatal)} />
        <Row label="Share held by the densest 1% of map cells" value={formatPercent(cells.topOnePercentShare, 0)} />
      </dl>

      <YearTable lines={years.lines} />

      <p className="mt-6 max-w-[58ch] text-sm text-ink-2">
        STATS19 lists injury collisions that were reported to the police; damage-only collisions are not in it. That is
        why a missing record counts against a claim only when the claim reports an injury and says police attended.{" "}
        <Link href="/method">Read the limits on the Method sheet</Link>.
      </p>
    </div>
  );
}
