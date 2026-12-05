import Link from "next/link";
import type { Stats19Summary } from "@/lib/contracts";
import { BarRows } from "@/components/charts/BarRows";
import { ChartFrame } from "@/components/charts/ChartFrame";
import { EmptyState } from "@/components/ui/States";
import { formatInt, formatPercent, plural } from "@/lib/format";
import { formatYearRange, summariseSpeed, summariseTail } from "@/lib/overview/derive";

/*
 * Third chapter: how severe collisions are by speed limit, and how many casualties a car carries.
 * Importers: app/page.tsx. Input: Stats19Summary (real DfT STATS19 collisions).
 */
type SpeedRows = Stats19Summary["severityBySpeedLimit"];
type CarRows = Stats19Summary["casualtiesPerCar"];

const REBUILD = <code>uv run python -m claimscope.stats19</code>;

function NoRows({ what }: { what: string }) {
  return (
    <EmptyState title={`No ${what} in this build`}>
      The collision summary has no rows for this chart. Rebuild it with {REBUILD} from the pipeline folder.
    </EmptyState>
  );
}

/** Tail shares can be far below a tenth of a percent, so the precision follows the size. */
function formatTailShare(share: number): string {
  if (share >= 0.01) return formatPercent(share, 1);
  if (share >= 0.0001) return formatPercent(share, 2);
  return "under 0.01%";
}

function SpeedTable({ rows }: { rows: SpeedRows }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Collisions and share fatal or serious, by speed limit</caption>
      <thead>
        <tr>
          <th scope="col">Speed limit</th>
          <th scope="col" className="is-num">
            Collisions
          </th>
          <th scope="col" className="is-num">
            Fatal or serious
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.speedLimit}>
            <td className="num">{row.speedLimit} mph</td>
            <td className="num is-num">{formatInt(row.collisions)}</td>
            <td className="num is-num">{formatPercent(row.killedOrSeriousShare)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CarTable({ rows }: { rows: CarRows }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Cars in collisions, by number of casualties</caption>
      <thead>
        <tr>
          <th scope="col">Casualties in the car</th>
          <th scope="col" className="is-num">
            Cars
          </th>
          <th scope="col" className="is-num">
            Share of cars
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.casualties}>
            <td className="num">{row.casualties}</td>
            <td className="num is-num">{formatInt(row.vehicles)}</td>
            <td className="num is-num">{formatTailShare(row.share)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SpeedChart({ rows, period }: { rows: SpeedRows; period: string }) {
  const summary = summariseSpeed(rows);
  if (!summary) return <NoRows what="speed-limit rows" />;
  const title = `Collisions on ${summary.worst.speedLimit} mph roads are the most likely to be fatal or serious (${formatPercent(summary.worst.share)}), ${summary.ratio.toFixed(1)} times the share on ${summary.mildest.speedLimit} mph roads (${formatPercent(summary.mildest.share)}).`;
  return (
    <ChartFrame
      title={title}
      subtitle={`Share of collisions that were fatal or serious, by posted speed limit, ${period}. Most collisions, ${formatPercent(summary.commonestShareOfCollisions, 0)}, happen on ${summary.commonest.speedLimit} mph roads.`}
      source={
        <>
          Source: DfT STATS19, Open Government Licence v3. Posted limit, not the speed driven. A share of collisions,
          not a rate per mile or per vehicle.
        </>
      }
      table={<SpeedTable rows={rows} />}
    >
      <BarRows
        label="Share of collisions that were fatal or serious, by speed limit"
        labelWidth="6rem"
        rows={rows.map((row) => ({
          label: <span className="num">{row.speedLimit} mph</span>,
          value: row.killedOrSeriousShare,
          display: formatPercent(row.killedOrSeriousShare),
          note: `${formatInt(row.collisions)} collisions`,
        }))}
      />
    </ChartFrame>
  );
}

function CarChart({ rows, period }: { rows: CarRows; period: string }) {
  const summary = summariseTail(rows);
  if (!summary) return <NoRows what="casualty rows" />;
  const tail =
    summary.oneIn > 0
      ? `, and only 1 car in ${formatInt(summary.oneIn)} carries ${summary.fromCasualties} or more`
      : "";
  const title = `${formatPercent(summary.noCasualtyShare, 0)} of cars in a collision carry no casualty${tail}.`;
  return (
    <ChartFrame
      title={title}
      subtitle={`Cars involved in recorded collisions, by number of casualties in the car, ${period}.`}
      source={
        <>
          Source: DfT STATS19, Open Government Licence v3. Car-type vehicles only. A casualty is anyone injured, driver
          included.
        </>
      }
      table={<CarTable rows={rows} />}
    >
      <BarRows
        label="Share of cars by number of casualties in the car"
        labelWidth="7.5rem"
        rows={rows.map((row) => ({
          label: plural(row.casualties, "casualty", "casualties"),
          value: row.share,
          display: formatTailShare(row.share),
          note: `${formatInt(row.vehicles)} ${row.vehicles === 1 ? "car" : "cars"}`,
        }))}
      />
      <aside className="mt-6 border-l-2 border-ink pl-4">
        <p className="label">Where the harness uses this</p>
        <p className="mt-1 max-w-[60ch] text-sm text-ink-2">
          This real distribution is the basis of the occupant plausibility check. A claim whose injured count sits far
          out in the tail is flagged by the phantom_occupants scenario.{" "}
          <Link href="/triage">Open the triage queue</Link> to see the simulated claims that trip it.
        </p>
      </aside>
    </ChartFrame>
  );
}

export function RoadRisk({ stats }: { stats: Stats19Summary }) {
  const period = formatYearRange(stats.years);
  return (
    <div className="grid gap-x-12 gap-y-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <SpeedChart rows={stats.severityBySpeedLimit} period={period} />
      <div className="min-w-0 lg:border-l lg:border-rule lg:pl-12">
        <CarChart rows={stats.casualtiesPerCar} period={period} />
      </div>
    </div>
  );
}
