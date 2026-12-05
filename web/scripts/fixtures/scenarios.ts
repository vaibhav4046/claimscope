/**
 * The 13 fraud scenarios. Inputs are case fields and feature values only, never truth.
 *
 * Thresholds (a scenario fires when its condition holds):
 *   early_claim            policy age under 30 days and amount claimed of GBP 3000 or more
 *   amount_outlier         amount divided by the independent benchmark of 2 or more
 *   phantom_occupants      injured above declared occupants, or an exact STATS19-style casualty share under 1 percent
 *   collision_not_found    injury claim that asserts police attendance with no collision within 500 m and one day
 *   shared_contact_cluster phone or bank shared with at least one earlier claim as of the report date
 *   repairer_hotspot       repairer handled 15 percent or more of claims reported in the previous 180 days
 *   solicitor_hotspot      solicitor handled 15 percent or more of claims reported in the previous 180 days
 *   repeat_claimant        two or more earlier claims by the claimant in the previous 24 months
 *   narrative_duplicate    TF-IDF cosine of 0.6 or more with an earlier narrative
 *   identity_mismatch      phone or bank reused under a similar name with a different date of birth or address
 *   tariff_boundary        injury amount within 5 percent above a Civil Liability Act tariff band edge
 *   late_reporting         reported more than 30 days after the loss
 *   night_low_speed        loss in darkness on a road with a limit of 30 mph or less
 * Severity is 0 when not fired and otherwise 0.3 plus 0.7 times the distance past the threshold.
 */
import { SCENARIO_CODES, type Scenario, type ScenarioCode } from "../../lib/contracts";
import { edgeFor } from "./features";
import { CASUALTIES_PER_CAR, CASUALTY_TOTAL_CARS } from "./pools";
import { clamp, gbp, round } from "./rng";
import type { CaseBase, Features } from "./types";

interface Reading {
  /** null when the scenario does not fire, otherwise distance past the threshold in [0, 1]. */
  readonly excess: number | null;
  readonly evidence: string;
}

type Evaluate = (c: CaseBase, f: Features) => Reading;

const pct = (share: number): string => `${round(share * 100, 1)} percent`;
const fires = (condition: boolean, excess: number): number | null => (condition ? clamp(excess, 0, 1) : null);

export function casualtyShare(count: number): number {
  const row = CASUALTIES_PER_CAR.find((r) => r.casualties === count);
  return row ? row.vehicles / CASUALTY_TOTAL_CARS : 0;
}

function phantom(c: CaseBase): Reading {
  const { injuredCount: injured, declaredOccupants: declared } = c.vehicle;
  if (injured === 0) return { excess: null, evidence: `No injured occupants declared among ${declared} declared occupants.` };
  const share = casualtyShare(injured);
  const impossible = injured > declared;
  return {
    excess: fires(impossible || share < 0.01, impossible ? 0.5 + 0.25 * (injured - declared) : 0.4),
    evidence: `${injured} injured of ${declared} declared occupants, and ${pct(share)} of STATS19-style cars have ${injured} casualties.`,
  };
}

function collision(c: CaseBase, f: Features): Reading {
  if (c.claimType !== "third_party_injury") {
    return { excess: null, evidence: "Not an injury claim, so a missing collision record is not evidence." };
  }
  const found = c.collisionMatch.found;
  const detail = !c.policeAttendedClaimed ? "no police attendance is claimed" : found ? `a collision was found ${c.collisionMatch.distanceM} m away` : "no recorded collision within 500 m and one day";
  return { excess: fires(f.collision_missing === 1, 0.6), evidence: `Injury claim: ${detail}.` };
}

function supplier(name: string | undefined, share: number, role: string): Reading {
  return {
    excess: fires(share >= 0.15, (share - 0.15) / 0.25),
    evidence: `${name ?? `No ${role}`} handled ${pct(share)} of claims reported in the previous 180 days (fires from 15 percent).`,
  };
}

function tariff(c: CaseBase, f: Features): Reading {
  const edge = edgeFor(c.amountClaimed);
  if (f.tariff_edge !== 1 || edge === null) {
    return { excess: null, evidence: `Amount GBP ${gbp(c.amountClaimed)} is not within 5 percent above a tariff band edge.` };
  }
  const above = (c.amountClaimed / edge - 1) * 100;
  return { excess: fires(true, 1 - above / 5), evidence: `Injury amount GBP ${gbp(c.amountClaimed)} is ${round(above, 1)} percent above the GBP ${edge} tariff band edge.` };
}

const EVALUATORS: Record<ScenarioCode, { label: string; evaluate: Evaluate }> = {
  early_claim: {
    label: "Early claim after policy start",
    evaluate: (c, f) => ({
      excess: fires(f.policy_age_days < 30 && c.amountClaimed >= 3000, (30 - f.policy_age_days) / 30),
      evidence: `Policy started ${f.policy_age_days} days before the loss and the claim is GBP ${gbp(c.amountClaimed)} (fires under 30 days from GBP 3000).`,
    }),
  },
  amount_outlier: {
    label: "Amount far above benchmark",
    evaluate: (c, f) => ({
      excess: fires(f.amount_ratio >= 2, (f.amount_ratio - 2) / 2),
      evidence: `Claimed GBP ${gbp(c.amountClaimed)} against a benchmark of GBP ${gbp(c.amountBenchmark)}, ${round(f.amount_ratio, 2)} times (fires from 2 times).`,
    }),
  },
  phantom_occupants: { label: "Implausible injured occupants", evaluate: phantom },
  collision_not_found: { label: "Police-attended injury claim with no collision record", evaluate: collision },
  shared_contact_cluster: {
    label: "Phone or bank shared across claims",
    evaluate: (_c, f) => ({
      excess: fires(f.phone_shared_count + f.bank_shared_count >= 1, (f.phone_shared_count + f.bank_shared_count) / 4),
      evidence: `Phone shared with ${f.phone_shared_count} earlier claims and bank account with ${f.bank_shared_count} as of the report date.`,
    }),
  },
  repairer_hotspot: { label: "Repairer hotspot", evaluate: (c, f) => supplier(c.repairer?.name, f.repairer_share_180d, "repairer") },
  solicitor_hotspot: { label: "Solicitor hotspot", evaluate: (c, f) => supplier(c.solicitor?.name, f.solicitor_share_180d, "solicitor") },
  repeat_claimant: {
    label: "Repeat claimant",
    evaluate: (_c, f) => ({
      excess: fires(f.prior_claims_24m >= 2, (f.prior_claims_24m - 1) / 3),
      evidence: `${f.prior_claims_24m} earlier claims by the same claimant in the previous 24 months (fires from 2).`,
    }),
  },
  narrative_duplicate: {
    label: "Near-duplicate narrative",
    evaluate: (_c, f) => ({
      excess: fires(f.narrative_max_cosine >= 0.6, (f.narrative_max_cosine - 0.6) / 0.4),
      evidence: `Narrative has a TF-IDF cosine of ${round(f.narrative_max_cosine, 2)} with the closest earlier narrative (fires from 0.60).`,
    }),
  },
  identity_mismatch: {
    label: "Identity reuse with inconsistent details",
    evaluate: (_c, f) => ({
      excess: fires(f.identity_reuse_count >= 1, f.identity_reuse_count / 2),
      evidence: `${f.identity_reuse_count} earlier claims share a phone or bank account under a similar name with a different date of birth or address.`,
    }),
  },
  tariff_boundary: { label: "Injury amount just above tariff band edge", evaluate: tariff },
  late_reporting: {
    label: "Late reporting",
    evaluate: (_c, f) => ({
      excess: fires(f.report_delay_days > 30, (f.report_delay_days - 30) / 30),
      evidence: `Reported ${f.report_delay_days} days after the loss (fires after 30 days).`,
    }),
  },
  night_low_speed: {
    label: "Night-time low-speed loss",
    evaluate: (c, f) => ({
      excess: fires(f.night_low_speed === 1, 0.5),
      evidence: `Loss in ${c.location.lightConditions.toLowerCase()} on a road with a ${c.location.speedLimit ?? "unknown"} mph limit (fires in darkness at 30 mph or less).`,
    }),
  },
};

export function buildScenarios(c: CaseBase, f: Features): Scenario[] {
  return SCENARIO_CODES.map((code) => {
    const { label, evaluate } = EVALUATORS[code];
    const reading = evaluate(c, f);
    const fired = reading.excess !== null;
    return {
      code, label, fired,
      severity: fired ? round(clamp(0.3 + 0.7 * (reading.excess ?? 0), 0.3, 1), 4) : 0,
      evidence: reading.evidence,
    };
  });
}
