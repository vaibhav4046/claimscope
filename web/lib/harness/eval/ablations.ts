/**
 * The ablations: the same cases run with one capability removed.
 *
 * A tool ablation is NOT an independent removal of information. It removes a tool from the
 * investigation, but the model still scores a feature vector that carries related information
 * (shared-contact counts, the collision lookup, narrative similarity, the rule outputs), so the
 * delta is the value of the tool as a separate signal, not of the information it reads. The masked
 * variants also set those related features to a neutral value at scoring time (masking.ts); the
 * model is not retrained, so they are labelled masked.
 * Evidence recall in an ablation still counts the removed tool as missed, which is the cost.
 */
import { TOOL_NAMES, type ToolName } from "../../contracts";
import { bandOnlyDecision } from "../playbook";
import type { Decision } from "../policy";
import type { Assessment } from "../signals";
import { COLLISION_MASK, RING_MASK, SCENARIO_MASK, type FeatureMask } from "./masking";

export interface Ablation {
  readonly name: string;
  readonly description: string;
  readonly disabled: ReadonlySet<ToolName>;
  readonly policy?: (a: Assessment) => Decision;
  /** Keep the baseline's own recommendation instead of letting the verifier replace it. */
  readonly unguarded?: boolean;
  /** Model features set to a neutral value when scoring. The model is not retrained. */
  readonly mask?: FeatureMask;
}

const KEEP_FOR_SCORE_ONLY: readonly ToolName[] = ["get_case", "score_claim"];

const STILL_SEES = "Tool removed; the model still sees related features, so this is not an independent ablation.";
const MASKED = "Tool removed and related model features set to a neutral value when scoring (masked, not retrained).";

const ring = new Set<ToolName>(["ring_report"]);
const collision = new Set<ToolName>(["verify_collision"]);
const scenarios = new Set<ToolName>(["run_scenarios"]);

export const ABLATIONS: readonly Ablation[] = [
  {
    name: "no_ring_report",
    description: `${STILL_SEES} Related: shared-contact counts and strong link kinds.`,
    disabled: ring,
  },
  {
    name: "no_ring_report_masked",
    description: `${MASKED} Masked: shared-contact counts, strong link kinds.`,
    disabled: ring,
    mask: RING_MASK,
  },
  {
    name: "no_collision_check",
    description: `${STILL_SEES} Related: collision distance, casualty gap, the collision rule.`,
    disabled: collision,
  },
  {
    name: "no_collision_check_masked",
    description: `${MASKED} Masked: collision distance, casualty gap, the collision rule.`,
    disabled: collision,
    mask: COLLISION_MASK,
  },
  {
    name: "no_scenarios",
    description: `${STILL_SEES} Related: the rule outputs, narrative similarity, repairer and solicitor shares.`,
    disabled: scenarios,
  },
  {
    name: "no_scenarios_masked",
    description: `${MASKED} Masked: the rule outputs, narrative similarity, repairer and solicitor shares.`,
    disabled: scenarios,
    mask: SCENARIO_MASK,
  },
  {
    name: "score_only",
    description: "The model alone: only get_case and score_claim, referring on a high or critical band with no corroboration rule and no verifier.",
    disabled: new Set<ToolName>(TOOL_NAMES.filter((tool) => !KEEP_FOR_SCORE_ONLY.includes(tool))),
    policy: bandOnlyDecision,
    unguarded: true,
  },
];

/** The ablations that do not touch model features, for books whose model has different feature names. */
export const UNMASKED_ABLATIONS: readonly Ablation[] = ABLATIONS.filter((ablation) => ablation.mask === undefined);
