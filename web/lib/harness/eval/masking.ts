/**
 * Masked-feature variants of the tool ablations.
 *
 * Removing a tool does not remove what the model already knows: the model scores a feature vector
 * that carries shared-contact counts, the collision lookup, the narrative similarity and the rule
 * outputs. A masked ablation also sets those related features to the value they take when there is
 * nothing to report, at scoring time. The model is NOT retrained on the masked vector, so it is
 * scoring inputs it never saw in training and the result is a stress test of the model's
 * dependence on those features, not an estimate of a model built without them. Raw claim facts
 * (amount ratio, policy age, injured count and so on) stay, because masking them would remove the
 * claim itself.
 */
import type { CaseFile, ScenarioCode } from "../../contracts";
import { SCENARIO_CODES } from "../../contracts";

/** Feature name to the neutral value it is set to. */
export type FeatureMask = Readonly<Record<string, number>>;

const zeros = (names: readonly string[]): FeatureMask => Object.fromEntries(names.map((name) => [name, 0]));

/** Counts of earlier claims that share a contact, bank, vehicle or address, and the strong link kinds. */
export const RING_MASK: FeatureMask = zeros([
  "phone_prior_claims",
  "email_prior_claims",
  "bank_prior_claims",
  "vehicle_prior_claims",
  "address_prior_claims",
  "strong_link_kinds",
  "scenario_shared_contact_cluster",
]);

/** -1 is what the pipeline writes when the STATS19 lookup does not apply or finds nothing. */
const LOOKUP_NOT_APPLICABLE = -1;

export const COLLISION_MASK: FeatureMask = {
  collision_distance_m: LOOKUP_NOT_APPLICABLE,
  ...zeros(["collision_casualty_gap", "scenario_collision_not_found"]),
};

const SCENARIO_FEATURES = SCENARIO_CODES.map((code: ScenarioCode) => `scenario_${code}`);

/** The rule outputs, and the aggregates the rules are computed from (narrative, supplier shares). */
export const SCENARIO_MASK: FeatureMask = zeros([
  ...SCENARIO_FEATURES,
  "scenario_count",
  "narrative_near_dup_count",
  "narrative_max_similarity",
  "repairer_inflated_share_180d",
  "solicitor_tariff_edge_share_180d",
]);

/**
 * The case with the masked features set to their neutral values. A name the case does not have
 * throws: a mask that silently matched nothing would report an unchanged model as a masked one.
 */
export function maskFeatures(c: CaseFile, mask: FeatureMask): CaseFile {
  const unknown = Object.keys(mask).filter((name) => !Object.hasOwn(c.features, name));
  if (unknown.length > 0) throw new Error(`cannot mask feature(s) ${unknown.join(", ")}: ${c.id} has no such feature`);
  return { ...c, features: { ...c.features, ...mask } };
}
