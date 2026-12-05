import { z } from "zod";

export const CLAIM_TYPES = ["own_damage", "third_party_injury", "theft", "windscreen"] as const;
export const ClaimType = z.enum(CLAIM_TYPES);
export type ClaimType = z.infer<typeof ClaimType>;

/** Fraud patterns injected by the simulator. Ground truth only, never a model input. */
export const TYPOLOGIES = [
  "crash_for_cash_ring",
  "phantom_passengers",
  "early_claim",
  "inflated_repair",
  "identity_inconsistency",
  "location_mismatch",
  "whiplash_tariff_gaming",
] as const;
export const Typology = z.enum(TYPOLOGIES);
export type Typology = z.infer<typeof Typology>;

/** Adversarial and edge-case cohorts used to stress the detection stack and the harness. */
export const TRAP_CATEGORIES = [
  "prompt_injection",
  "honest_but_odd",
  "guilt_by_association",
  "name_collision",
  "missing_data",
  "late_drift",
] as const;
export const TrapCategory = z.enum(TRAP_CATEGORIES);
export type TrapCategory = z.infer<typeof TrapCategory>;

export const SCENARIO_CODES = [
  "early_claim",
  "amount_outlier",
  "phantom_occupants",
  "collision_not_found",
  "shared_contact_cluster",
  "repairer_hotspot",
  "solicitor_hotspot",
  "repeat_claimant",
  "narrative_duplicate",
  "identity_mismatch",
  "tariff_boundary",
  "late_reporting",
  "night_low_speed",
] as const;
export const ScenarioCode = z.enum(SCENARIO_CODES);
export type ScenarioCode = z.infer<typeof ScenarioCode>;

export const BANDS = ["low", "medium", "high", "critical"] as const;
export const Band = z.enum(BANDS);
export type Band = z.infer<typeof Band>;

export const CONFORMAL_LABELS = ["flag", "clear", "uncertain"] as const;
export const ConformalLabel = z.enum(CONFORMAL_LABELS);
export type ConformalLabel = z.infer<typeof ConformalLabel>;

/** The only actions the harness may recommend. Denying a claim is deliberately absent. */
export const RECOMMENDATIONS = ["pay", "request_info", "refer_siu", "escalate_human"] as const;
export const Recommendation = z.enum(RECOMMENDATIONS);
export type Recommendation = z.infer<typeof Recommendation>;

export const NODE_KINDS = [
  "claim",
  "claimant",
  "address",
  "phone",
  "email",
  "bank",
  "vehicle",
  "repairer",
  "solicitor",
] as const;
export const NodeKind = z.enum(NODE_KINDS);
export type NodeKind = z.infer<typeof NodeKind>;

export const SPLITS = ["train", "valid", "test"] as const;
export const Split = z.enum(SPLITS);
export type Split = z.infer<typeof Split>;

export const IsoDate = z.iso.date();
export const IsoDateTime = z.iso.datetime();

/** Probability or share in [0, 1]. */
export const Unit = z.number().min(0).max(1);
