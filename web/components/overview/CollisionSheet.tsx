import type { Stats19Summary } from "@/lib/contracts";
import { BarRows } from "@/components/charts/BarRows";
import { ChartFrame } from "@/components/charts/ChartFrame";
import { HexMap } from "@/components/charts/HexMap";
import { EmptyState } from "@/components/ui/States";
import { formatInt, formatPercent } from "@/lib/format";
import { formatYearRange, summariseHexes } from "@/lib/overview/derive";
import { CollisionLedger } from "./CollisionLedger";

/*
 * First chapter of the Overview: the hex survey sheet beside a ledger of headline numbers.
 * Importers: app/page.tsx. Input: Stats19Summary (real DfT STATS19 collisions).
 */
function ForceBars({ forces }: { forces: Stats19Summary["topForces"] }) {
  return (
    <div>
      <p className="label">Police forces with the most collisions</p>
      <div className="mt-2">
        <BarRows
          label="Collisions by police force, top forces"
          labelWidth="7.5rem"
          rows={forces.map((row) => ({ label: row.force, value: row.collisions, display: formatInt(row.collisions) }))}
        />
      </div>
    </div>
  );
}

function ForceTable({ stats }: { stats: Stats19Summary }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Police forces with the most collisions</caption>
      <thead>
        <tr>
          <th scope="col">Police force</th>
          <th scope="col" className="is-num">
            Collisions
          </th>
          <th scope="col" className="is-num">
            Share of all
          </th>
        </tr>
      </thead>
      <tbody>
        {stats.topForces.map((row) => (
          <tr key={row.force}>
            <td>{row.force}</td>
            <td className="num is-num">{formatInt(row.collisions)}</td>
            <td className="num is-num">{formatPercent(row.collisions / Math.max(1, stats.totals.collisions))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CollisionSheet({ stats }: { stats: Stats19Summary }) {
  const period = formatYearRange(stats.years);
  const cells = summariseHexes(stats.hexes);
  const unmapped = Math.max(0, stats.totals.collisions - cells.collisions);
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-7">
        <ChartFrame
          title={`The map places ${formatInt(cells.collisions)} collisions in ${formatInt(cells.cells)} cells. The densest holds ${formatInt(cells.maxCount)}, and half of all cells hold ${formatInt(cells.medianCount)} or fewer.`}
          subtitle={
            <>
              Great Britain, {period}. No base map is drawn: the collisions alone trace the coast and the road network.
            </>
          }
          source={
            <>
              Source: Department for Transport road safety data (STATS19), Open Government Licence v3.
              {unmapped > 0
                ? ` ${formatInt(unmapped)} collisions without a usable grid reference are left off the map.`
                : ""}
            </>
          }
          table={<ForceTable stats={stats} />}
        >
          {cells.cells >= 2 ? (
            <HexMap hexes={stats.hexes} periodLabel={period}>
              <ForceBars forces={stats.topForces} />
            </HexMap>
          ) : (
            <EmptyState title="This build has no map cells">
              The collision summary holds fewer than two hexagons, so there is nothing to draw. Rebuild it with{" "}
              <code>uv run python -m claimscope.stats19</code> from the pipeline folder.
            </EmptyState>
          )}
        </ChartFrame>
      </div>
      <div className="min-w-0 lg:col-span-5">
        <CollisionLedger stats={stats} />
      </div>
    </div>
  );
}
