import Link from "next/link";
import type { Live } from "@/lib/contracts";
import { BarRows } from "@/components/charts/BarRows";
import { Icon } from "@/components/ui/Icon";
import { formatDate, formatDateTime, formatInt, humanise, plural } from "@/lib/format";
import { STALE_AFTER_DAYS, listFreshness } from "@/lib/overview/derive";

/*
 * The live panel: as-of dates and counts of the two public sanctions lists, recent UK designations.
 * Importers: app/page.tsx. Input: Live["sanctions"] and Live["builtAt"] (real public lists, rebuilt by the refresh command).
 */
type Sanctions = Live["sanctions"];

interface ListStatusProps {
  name: string;
  asOf: string;
  entries: number;
  builtAt: string;
}

/** One list: name, as-of date, entry count, and in words whether the build is far past that date. */
function ListStatus({ name, asOf, entries, builtAt }: ListStatusProps) {
  const { days, stale } = listFreshness(asOf, builtAt);
  return (
    <li className="border-b border-rule py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-semibold text-ink">{name}</p>
        <p className="num text-sm text-ink">
          {formatInt(entries)} <span className="font-sans text-xs text-ink-3">entries</span>
        </p>
      </div>
      <p className="num mt-0.5 text-xs text-ink-2">As of {formatDate(asOf)}</p>
      {stale ? (
        <p className="mt-2 flex items-start gap-2 border border-signal bg-signal-wash px-2.5 py-1.5 text-xs text-signal-ink">
          <Icon name="alert" size={14} className="mt-px shrink-0" />
          <span>
            Stale: this list is {plural(days, "day")} older than the build, past the {STALE_AFTER_DAYS}-day limit.
            Screening against it may miss recent designations.
          </span>
        </p>
      ) : (
        <p className="mt-0.5 text-xs text-ink-3">
          {days === 0 ? "Same day as the build." : `${plural(days, "day")} before the build.`}
        </p>
      )}
    </li>
  );
}

function RegimeBars({ sanctions }: { sanctions: Sanctions }) {
  const rows = [...sanctions.byRegimeLast90Days].sort((a, b) => b.count - a.count);
  const top = rows[0];
  return (
    <div className="mt-6">
      <p className="label">UK designations in the last 90 days, by regime</p>
      <p className="mt-1 max-w-[50ch] text-sm text-ink-2">
        {top
          ? `${formatInt(sanctions.ukDesignatedLast90Days)} designations in total; ${formatInt(top.count)} of them under the ${top.regime} regime.`
          : "No UK designations were made in the last 90 days."}
      </p>
      {top ? (
        <div className="mt-3">
          <BarRows
            label="UK designations in the last 90 days, by regime"
            labelWidth="10rem"
            rows={rows.map((row) => ({ label: row.regime, value: row.count, display: formatInt(row.count) }))}
          />
        </div>
      ) : null}
    </div>
  );
}

function RecentTable({ rows }: { rows: Sanctions["recentUk"] }) {
  return (
    <div
      className="max-h-[27rem] overflow-auto border border-rule"
      tabIndex={0}
      role="region"
      aria-label="Latest UK designations, scrolls in both directions"
    >
      <table className="ledger">
        <caption className="sr-only">Latest UK sanctions designations, newest first</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky top-0">
              Name
            </th>
            <th scope="col" className="sticky top-0">
              Type
            </th>
            <th scope="col" className="sticky top-0">
              Regime
            </th>
            <th scope="col" className="sticky top-0">
              Designated on
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.name}</td>
              <td className="whitespace-nowrap">{humanise(row.type)}</td>
              <td>{row.regime}</td>
              <td className="num whitespace-nowrap">{formatDate(row.designatedOn)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SanctionsPanel({ live }: { live: Live }) {
  const { sanctions, builtAt } = live;
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="min-w-0">
        <ul aria-label="Sanctions lists and their as-of dates" className="border-t border-rule">
          <ListStatus
            name="UK Sanctions List"
            asOf={sanctions.ukAsOf}
            entries={sanctions.ukEntries}
            builtAt={builtAt}
          />
          <ListStatus
            name="OFAC Specially Designated Nationals"
            asOf={sanctions.ofacAsOf}
            entries={sanctions.ofacEntries}
            builtAt={builtAt}
          />
        </ul>
        <RegimeBars sanctions={sanctions} />
      </div>
      <div className="min-w-0">
        <p className="label">Latest UK designations</p>
        <div className="mt-2">
          {sanctions.recentUk.length > 0 ? (
            <RecentTable rows={sanctions.recentUk} />
          ) : (
            <p className="text-sm text-ink-2">No recent UK designations are in this build.</p>
          )}
        </div>
      </div>
      <p className="max-w-[78ch] text-xs text-ink-3 lg:col-span-2">
        Both lists are public. UK Sanctions List: Foreign, Commonwealth and Development Office, Open Government Licence
        v3.0. OFAC Specially Designated Nationals and Blocked Persons List: US Treasury, US government work in the
        public domain. Built {formatDateTime(builtAt)}. These lists feed the payee check:{" "}
        <Link href="/screen">screen a payee name against both</Link>.
      </p>
    </div>
  );
}
