/**
 * Model features derived from case attributes only, never from truth. Graph and count
 * features use as-of semantics: only claims reported on or before this claim's report date.
 */
import type { FeatureSpec } from "../../lib/contracts";
import { NO_JUNCTION, TARIFF_EDGES } from "./pools";
import { diffDays, round } from "./rng";
import type { CaseBase, Features } from "./types";

export const FEATURE_SPECS: readonly FeatureSpec[] = [
  { name: "amount_ratio", description: "Amount claimed divided by the independent benchmark", kind: "ratio" },
  { name: "amount_k", description: "Amount claimed in thousands of GBP", kind: "numeric" },
  { name: "policy_age_days", description: "Days from policy inception to loss", kind: "count" },
  { name: "report_delay_days", description: "Days from loss to report", kind: "count" },
  { name: "injured_count", description: "Injured occupants declared", kind: "count" },
  { name: "injured_per_occupant", description: "Injured occupants divided by declared occupants", kind: "ratio" },
  { name: "is_injury", description: "Third party injury claim", kind: "binary" },
  { name: "police_claimed", description: "Claimant says police attended", kind: "binary" },
  { name: "collision_missing", description: "Injury claim asserts police attendance but no STATS19 collision matched", kind: "binary" },
  { name: "night_low_speed", description: "Loss in darkness on a road with a limit of 30 mph or less", kind: "binary" },
  { name: "low_speed_junction", description: "Loss at a junction on a road with a limit of 30 mph or less", kind: "binary" },
  { name: "phone_shared_count", description: "Earlier claims sharing this phone number", kind: "count" },
  { name: "bank_shared_count", description: "Earlier claims sharing this bank account", kind: "count" },
  { name: "repairer_share_180d", description: "Share of claims in the previous 180 days handled by this repairer", kind: "ratio" },
  { name: "solicitor_share_180d", description: "Share of claims in the previous 180 days handled by this solicitor", kind: "ratio" },
  { name: "prior_claims_24m", description: "Earlier claims by the same claimant in the previous 24 months", kind: "count" },
  { name: "narrative_max_cosine", description: "Highest TF-IDF cosine between this narrative and an earlier one", kind: "ratio" },
  { name: "identity_reuse_count", description: "Earlier claims sharing phone or bank under a similar name with a different date of birth or address", kind: "count" },
  { name: "tariff_edge", description: "Injury amount within 5 percent above a whiplash tariff band edge", kind: "binary" },
  { name: "missing_fields", description: "Missing phone, email, bank, date of birth or documents", kind: "count" },
];

const WINDOW_DAYS = 180;
const MIN_WINDOW_CLAIMS = 10;
const PRIOR_DAYS = 730;

export function tokenise(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** The tariff band edge an amount sits just above, or null. */
export function edgeFor(amount: number): number | null {
  return TARIFF_EDGES.find((edge) => amount >= edge && amount <= edge * 1.05) ?? null;
}

type Vector = Map<string, number>;

function tfidfVectors(texts: readonly string[]): Vector[] {
  const docs = texts.map(tokenise);
  const df = new Map<string, number>();
  for (const tokens of docs) for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  return docs.map((tokens) => {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    const weights = new Map<string, number>();
    for (const [t, count] of tf) {
      weights.set(t, (1 + Math.log(count)) * (Math.log((docs.length + 1) / ((df.get(t) ?? 0) + 1)) + 1));
    }
    const norm = Math.sqrt([...weights.values()].reduce((sum, w) => sum + w * w, 0));
    return new Map([...weights].map(([t, w]) => [t, w / norm]));
  });
}

function cosine(a: Vector, b: Vector): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small) dot += w * (large.get(t) ?? 0);
  return dot;
}

function similarName(a: string, b: string): boolean {
  const tokens = tokenise(b).filter((t) => t.length >= 4);
  return tokenise(a).some((x) => x.length >= 4 && tokens.some((y) => y.slice(0, 4) === x.slice(0, 4)));
}

const present = <T>(value: T | null): value is T => value !== null;

function reusedIdentity(c: CaseBase, other: CaseBase): boolean {
  const sameContact =
    (present(c.claimant.phoneId) && c.claimant.phoneId === other.claimant.phoneId) ||
    (present(c.claimant.bankId) && c.claimant.bankId === other.claimant.bankId);
  if (!sameContact || !similarName(c.claimant.name, other.claimant.name)) return false;
  const dobDiffers = present(c.claimant.dobYear) && present(other.claimant.dobYear) && c.claimant.dobYear !== other.claimant.dobYear;
  return dobDiffers || c.claimant.addressId !== other.claimant.addressId;
}

function supplierShare(c: CaseBase, window: readonly CaseBase[], pick: (x: CaseBase) => { id: string } | null): number {
  const mine = pick(c);
  if (!mine || window.length < MIN_WINDOW_CLAIMS) return 0;
  return window.filter((o) => pick(o)?.id === mine.id).length / window.length;
}

export function deriveFeatures(cases: readonly CaseBase[]): Features[] {
  const vectors = tfidfVectors(cases.map((c) => c.narrative));
  return cases.map((c, i) => {
    const earlier = cases.filter((o, j) => j !== i && o.reportedDate <= c.reportedDate);
    const window = earlier.filter((o) => diffDays(c.reportedDate, o.reportedDate) <= WINDOW_DAYS);
    const injury = c.claimType === "third_party_injury";
    const limit = c.location.speedLimit;
    const slow = limit !== null && limit <= 30;
    const dark = c.location.lightConditions.startsWith("Darkness");
    const sharedWith = (key: "phoneId" | "bankId"): number =>
      present(c.claimant[key]) ? earlier.filter((o) => o.claimant[key] === c.claimant[key]).length : 0;
    const missing = [c.claimant.phoneId, c.claimant.emailId, c.claimant.bankId, c.claimant.dobYear].filter((v) => v === null).length;
    const cosines = earlier.map((o) => cosine(vectors[i], vectors[cases.indexOf(o)]));
    const values: Features = {
      amount_ratio: c.amountClaimed / c.amountBenchmark,
      amount_k: c.amountClaimed / 1000,
      policy_age_days: diffDays(c.lossDate, c.policyInceptionDate),
      report_delay_days: diffDays(c.reportedDate, c.lossDate),
      injured_count: c.vehicle.injuredCount,
      injured_per_occupant: c.vehicle.injuredCount / c.vehicle.declaredOccupants,
      is_injury: injury ? 1 : 0,
      police_claimed: c.policeAttendedClaimed ? 1 : 0,
      collision_missing: injury && c.policeAttendedClaimed && !c.collisionMatch.found ? 1 : 0,
      night_low_speed: dark && slow ? 1 : 0,
      low_speed_junction: slow && c.location.junctionDetail !== NO_JUNCTION ? 1 : 0,
      phone_shared_count: sharedWith("phoneId"),
      bank_shared_count: sharedWith("bankId"),
      repairer_share_180d: supplierShare(c, window, (x) => x.repairer),
      solicitor_share_180d: supplierShare(c, window, (x) => x.solicitor),
      prior_claims_24m: earlier.filter(
        (o) => o.claimant.id === c.claimant.id && o.lossDate < c.lossDate && diffDays(c.lossDate, o.lossDate) <= PRIOR_DAYS,
      ).length,
      narrative_max_cosine: cosines.length === 0 ? 0 : Math.max(...cosines),
      identity_reuse_count: earlier.filter((o) => reusedIdentity(c, o)).length,
      tariff_edge: injury && edgeFor(c.amountClaimed) !== null ? 1 : 0,
      missing_fields: missing + (c.documents.length === 0 ? 1 : 0),
    };
    return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, round(v, 6)]));
  });
}
