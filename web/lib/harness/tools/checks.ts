/**
 * verify_collision and plausibility: checks against real STATS19 data.
 *
 * STATS19 holds injury collisions only. A missing record is therefore evidence solely for an
 * injury claim that asserts police attendance; for any other claim the tool says it does not apply.
 */
import { z } from "zod";
import { Unit } from "../../contracts";
import { COLLISION_TOLERANCE_DAYS, COLLISION_TOLERANCE_M, IMPLAUSIBLE_TAIL_SHARE } from "../constants";
import { fmtPct } from "../numfmt";
import { defineTool, NoInput } from "./types";

export const CollisionOutput = z.object({
  /** An injury claim that asserts police attendance, the only case where absence is evidence. */
  applicable: z.boolean(),
  policeAttendedClaimed: z.boolean(),
  claimType: z.string(),
  /** A record was found within the tolerance below. */
  found: z.boolean(),
  distanceM: z.number().nullable(),
  daysDiff: z.number().nullable(),
  severity: z.enum(["fatal", "serious", "slight"]).nullable(),
  casualtiesInRecord: z.number().nullable(),
  vehiclesInRecord: z.number().nullable(),
  toleranceM: z.number(),
  toleranceDays: z.number(),
  conclusion: z.enum(["matched", "not_found", "not_applicable"]),
});
export type CollisionOutput = z.infer<typeof CollisionOutput>;

export const verifyCollisionTool = defineTool({
  name: "verify_collision",
  description: "Look the claimed loss up in real police-recorded STATS19 collisions within 500 m and one day.",
  input: NoInput,
  output: CollisionOutput,
  run(_input, { caseFile: c }): CollisionOutput {
    const m = c.collisionMatch;
    const withinTolerance =
      m.found &&
      m.distanceM !== null &&
      m.distanceM <= COLLISION_TOLERANCE_M &&
      m.daysDiff !== null &&
      Math.abs(m.daysDiff) <= COLLISION_TOLERANCE_DAYS;
    const applicable = c.claimType === "third_party_injury" && c.policeAttendedClaimed;
    return {
      applicable,
      policeAttendedClaimed: c.policeAttendedClaimed,
      claimType: c.claimType,
      found: withinTolerance,
      distanceM: withinTolerance ? m.distanceM : null,
      daysDiff: withinTolerance ? m.daysDiff : null,
      severity: withinTolerance ? m.severity : null,
      casualtiesInRecord: withinTolerance ? m.casualtiesInRecord : null,
      vehiclesInRecord: withinTolerance ? m.vehiclesInRecord : null,
      toleranceM: COLLISION_TOLERANCE_M,
      toleranceDays: COLLISION_TOLERANCE_DAYS,
      conclusion: withinTolerance ? "matched" : applicable ? "not_found" : "not_applicable",
    };
  },
  summarise: (o) =>
    o.conclusion === "matched"
      ? `STATS19 collision found ${o.distanceM} m and ${o.daysDiff} day(s) from the claimed loss`
      : o.conclusion === "not_found"
        ? `no STATS19 collision within ${o.toleranceM} m and ${o.toleranceDays} day of an injury claim that asserts police attendance`
        : "collision check does not apply: STATS19 holds injury collisions only",
});

export const PlausibilityOutput = z.object({
  declaredOccupants: z.number().int(),
  injuredCount: z.number().int(),
  /** Share of real STATS19 cars that had this many casualties or more. Null when nobody was injured. */
  statsTailShare: Unit.nullable(),
  amountRatio: z.number().nullable(),
  verdict: z.enum(["impossible", "implausible", "plausible", "not_applicable"]),
});
export type PlausibilityOutput = z.infer<typeof PlausibilityOutput>;

export const plausibilityTool = defineTool({
  name: "plausibility",
  description: "Check the injured count against declared occupants and against how many casualties real cars had in STATS19.",
  input: NoInput,
  output: PlausibilityOutput,
  run(_input, { caseFile: c, data }): PlausibilityOutput {
    const { declaredOccupants, injuredCount } = c.vehicle;
    const amountRatio = c.amountBenchmark > 0 ? c.amountClaimed / c.amountBenchmark : null;
    if (injuredCount === 0) {
      return { declaredOccupants, injuredCount, statsTailShare: null, amountRatio, verdict: "not_applicable" };
    }
    const tail = data
      .stats19()
      .casualtiesPerCar.filter((row) => row.casualties >= injuredCount)
      .reduce((sum, row) => sum + row.share, 0);
    const statsTailShare = Math.min(1, tail);
    const verdict =
      injuredCount > declaredOccupants ? "impossible" : statsTailShare < IMPLAUSIBLE_TAIL_SHARE ? "implausible" : "plausible";
    return { declaredOccupants, injuredCount, statsTailShare, amountRatio, verdict };
  },
  summarise: (o) =>
    o.verdict === "not_applicable"
      ? "no injuries claimed, occupancy check does not apply"
      : `${o.injuredCount} injured among ${o.declaredOccupants} occupants: ${o.verdict}` +
        `${o.statsTailShare === null ? "" : ` (${fmtPct(o.statsTailShare)} of STATS19 cars had that many casualties or more)`}`,
});
