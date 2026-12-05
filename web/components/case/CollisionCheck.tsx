import { Icon } from "@/components/ui/Icon";
import type { CaseFile, Stats19Summary } from "@/lib/contracts";
import { casualtyTailShare } from "@/lib/case/derive";
import { formatInt, formatPercent, plural } from "@/lib/format";
import { COLLISION_TOLERANCE_DAYS, COLLISION_TOLERANCE_M, IMPLAUSIBLE_TAIL_SHARE } from "@/lib/harness/constants";

function yearSpan(years: readonly number[]): string {
  return years.length === 0 ? "year range unknown" : `from ${Math.min(...years)} to ${Math.max(...years)}`;
}

type Verdict = "supported" | "unsupported" | "neutral";

function Mark({ verdict }: { verdict: Verdict }) {
  if (verdict === "supported") return <Icon name="check" size={18} className="text-ok" />;
  if (verdict === "unsupported") return <Icon name="alert" size={18} className="text-signal" />;
  return <Icon name="search" size={18} className="text-ink-3" />;
}

function Check({ verdict, title, children }: { verdict: Verdict; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 border-b border-rule py-4">
      <span className="pt-0.5">
        <Mark verdict={verdict} />
      </span>
      <div>
        <p className="font-medium text-ink">{title}</p>
        <div className="mt-1 max-w-[68ch] text-sm text-ink-2">{children}</div>
      </div>
    </li>
  );
}

/** STATS19 holds injury collisions only, so an empty result counts against a claim only when it is an injury claim that asserts police attendance. */
function absenceCounts(c: CaseFile): boolean {
  return c.policeAttendedClaimed && (c.vehicle.injuredCount > 0 || c.claimType === "third_party_injury");
}

function NoRecord({ c }: { c: CaseFile }) {
  const counts = absenceCounts(c);
  return (
    <Check verdict={counts ? "unsupported" : "neutral"} title="No police-recorded collision found">
      No STATS19 record lies within {COLLISION_TOLERANCE_M} m and {plural(COLLISION_TOLERANCE_DAYS, "day")} of the claimed place and date.{" "}
      {counts
        ? "The claim is for injuries and says police attended, so a police record should exist. That is a reason to ask, not a finding."
        : "STATS19 holds only collisions with injuries that police recorded, so for this claim an empty result proves little."}
    </Check>
  );
}

function CollisionLookup({ c }: { c: CaseFile }) {
  const match = c.collisionMatch;
  if (!match.found) return <NoRecord c={c} />;
  return (
    <Check verdict="supported" title="A police-recorded collision matches">
      Record <span className="num">{match.collisionIndex}</span>
      {match.severity ? `, ${match.severity} severity` : ""}: <span className="num">{formatInt(match.distanceM ?? 0)}</span> m from the claimed
      location and {plural(Math.abs(match.daysDiff ?? 0), "day")} from the loss date, with {plural(match.vehiclesInRecord ?? 0, "vehicle")}{" "}
      and {plural(match.casualtiesInRecord ?? 0, "casualty", "casualties")} on the record.
    </Check>
  );
}

function Attendance({ c }: { c: CaseFile }) {
  if (!c.policeAttendedClaimed) {
    return (
      <Check verdict="neutral" title="No police attendance claimed">
        The claimant did not say police attended, so there is nothing to confirm or contradict.
      </Check>
    );
  }
  const verdict = c.collisionMatch.found ? "supported" : absenceCounts(c) ? "unsupported" : "neutral";
  return (
    <Check verdict={verdict} title="Police attendance was claimed">
      {c.collisionMatch.found
        ? "A police record exists near the place and date, which is consistent with attendance."
        : "The claimant says police attended and no police-recorded collision matches the place and date. For a damage-only claim that proves little, because STATS19 holds injury collisions only."}
    </Check>
  );
}

function Occupancy({ c, stats }: { c: CaseFile; stats: Stats19Summary }) {
  const injured = c.vehicle.injuredCount;
  if (injured === 0) {
    return (
      <Check verdict="neutral" title="No injuries claimed">
        With none injured there is no occupancy to compare against real collisions.
      </Check>
    );
  }
  const share = casualtyTailShare(stats.casualtiesPerCar, injured);
  const rare = share < IMPLAUSIBLE_TAIL_SHARE;
  return (
    <Check verdict={rare ? "unsupported" : "supported"} title={`${plural(injured, "person", "people")} injured in one car`}>
      In real STATS19 records {formatPercent(share, 1)} of cars had {injured} or more casualties
      {rare ? `, below the ${formatPercent(IMPLAUSIBLE_TAIL_SHARE, 0)} line the harness treats as implausible.` : ", which is within the range real collisions reach."} The
      claim declares {plural(c.vehicle.declaredOccupants, "occupant")}.
    </Check>
  );
}

/**
 * The claim held up against real police-recorded collisions. The data is the Department for
 * Transport's STATS19 release, used as published. Supported, unsupported and not applicable are
 * told apart by icon shape and by words.
 */
export function CollisionCheck({ c, stats }: { c: CaseFile; stats: Stats19Summary }) {
  return (
    <ul aria-label="STATS19 checks" className="border-t border-rule">
      <CollisionLookup c={c} />
      <Attendance c={c} />
      <Occupancy c={c} stats={stats} />
      <li className="py-3 text-xs text-ink-3">
        STATS19 here covers {formatInt(stats.totals.collisions)} real collisions, {yearSpan(stats.years)}. The claim itself is simulated, so a match tests the
        lookup, not a real person&apos;s account.
      </li>
    </ul>
  );
}
