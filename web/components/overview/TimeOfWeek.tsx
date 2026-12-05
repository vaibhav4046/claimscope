import Link from "next/link";
import type { ReactNode } from "react";
import type { Stats19Summary } from "@/lib/contracts";
import { ChartFrame } from "@/components/charts/ChartFrame";
import { HeatGrid, HeatGridTable } from "@/components/charts/HeatGrid";
import { formatInt, formatPercent } from "@/lib/format";
import { formatYearRange } from "@/lib/overview/derive";
import { COMMUTE_PEAKS, DAY_NAMES, hourSpan, rangeSpan, summariseHeat, type HeatSummary } from "@/lib/overview/heat";

/*
 * Second chapter: collisions by hour of day and day of the week, with three facts read off the grid.
 * Importers: app/page.tsx. Input: Stats19Summary["hourByDow"] (real DfT STATS19 collisions).
 */
function Fact({ label, value, children }: { label: string; value: ReactNode; children: ReactNode }) {
  return (
    <div className="border-t border-rule-strong pt-3">
      <dt className="label">{label}</dt>
      <dd className="mt-1">
        <span className="num text-xl font-medium text-ink">{value}</span>
        <span className="mt-1.5 block max-w-[44ch] text-sm text-ink-2">{children}</span>
      </dd>
    </div>
  );
}

interface FactsProps {
  heat: HeatSummary;
  busiest: string;
  quietest: string;
}

function Facts({ heat, busiest, quietest }: FactsProps) {
  return (
    <dl className="mt-3 grid gap-x-8 gap-y-5 md:grid-cols-3 xl:grid-cols-1">
      <Fact label="Busiest hour of the week" value={`${formatInt(heat.busiest.count)} collisions`}>
        {busiest}, which is {Math.round(heat.busiest.count / Math.max(1, heat.quietest.count))} times the quietest hour,{" "}
        {quietest} ({formatInt(heat.quietest.count)}).
      </Fact>
      <Fact label="Commuting peaks" value={formatPercent(heat.commuteShare, 0)}>
        of all collisions fall on a weekday between {COMMUTE_PEAKS.map(rangeSpan).join(" and ")}, which is{" "}
        {formatPercent(heat.commuteHoursShare, 0)} of the hours in a week.
      </Fact>
      <Fact label="Weekend small hours" value={`${heat.smallHoursWeekendRatio.toFixed(1)} times`}>
        as many collisions per day between midnight and 03:00 on Saturday and Sunday as on a weekday.
      </Fact>
    </dl>
  );
}

export function TimeOfWeek({ stats }: { stats: Stats19Summary }) {
  const heat = summariseHeat(stats.hourByDow);
  const period = formatYearRange(stats.years);
  const busiest = `${DAY_NAMES[heat.busiest.day]} ${hourSpan(heat.busiest.hour)}`;
  const quietest = `${DAY_NAMES[heat.quietest.day]} ${hourSpan(heat.quietest.hour)}`;
  const headline = `Weekday commuting peaks hold ${formatPercent(heat.commuteShare, 0)} of collisions in ${formatPercent(heat.commuteHoursShare, 0)} of the week's hours, and ${busiest} is the busiest hour.`;
  return (
    <div className="grid gap-x-12 gap-y-10 xl:grid-cols-12">
      <div className="min-w-0 xl:col-span-8">
        <ChartFrame
          title={headline}
          subtitle={`Collisions by hour of day (columns) and day of the week (rows), ${period}, at the time the police recorded.`}
          source={
            <>
              Source: Department for Transport road safety data (STATS19), Open Government Licence v3.{" "}
              {formatInt(heat.total)} collisions with a recorded time.
            </>
          }
          table={<HeatGridTable values={stats.hourByDow} />}
        >
          <HeatGrid
            values={stats.hourByDow}
            unit="collisions"
            label={`Heat grid of collisions by hour of day and day of the week. Busiest hour: ${busiest}, ${formatInt(heat.busiest.count)} collisions.`}
            peak={{ day: heat.busiest.day, hour: heat.busiest.hour }}
            peaks={COMMUTE_PEAKS}
          />
        </ChartFrame>
      </div>
      <div className="min-w-0 xl:col-span-4">
        <p className="label">Reading the grid</p>
        <Facts heat={heat} busiest={busiest} quietest={quietest} />
        <p className="mt-6 max-w-[44ch] text-sm text-ink-2">
          Simulated claims are described against this background. The <Link href="/triage">triage queue</Link> shows
          which of them trip scenarios such as night_low_speed.
        </p>
      </div>
    </div>
  );
}
