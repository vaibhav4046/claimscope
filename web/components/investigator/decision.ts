import { Recommendation } from "@/lib/contracts";
import { OUTCOME_LABELS } from "./reportCopy";

/**
 * A person's choice on a report. It lives in React state only: nothing is sent anywhere and
 * nothing is paid, declined or referred. `at` is an ISO timestamp taken when the button was pressed.
 */
export type Decision =
  | { kind: "approved"; outcome: Recommendation; at: string }
  | { kind: "info_requested"; outcome: "request_info"; at: string }
  | { kind: "overridden"; outcome: Recommendation; reason: string; at: string };

export type OverrideCheck =
  | { ok: true; outcome: Recommendation; reason: string }
  | { ok: false; errors: { outcome: string | null; reason: string | null } };

/** Both fields are required: an override with no reason cannot be reviewed later. */
export function checkOverride(outcome: string, reason: string): OverrideCheck {
  const parsed = Recommendation.safeParse(outcome);
  const trimmed = reason.trim();
  if (parsed.success && trimmed.length > 0) return { ok: true, outcome: parsed.data, reason: trimmed };
  return {
    ok: false,
    errors: {
      outcome: parsed.success ? null : "Choose the outcome you want to record.",
      reason: trimmed.length > 0 ? null : "Say why you are overriding the recommendation.",
    },
  };
}

/** One sentence for the confirmation block. */
export function describeDecision(decision: Decision, recommended: Recommendation): string {
  const outcome = OUTCOME_LABELS[decision.outcome].toLowerCase();
  switch (decision.kind) {
    case "approved":
      return `You approved the recommendation: ${outcome}.`;
    case "info_requested":
      return "You chose to request more information before deciding.";
    case "overridden":
      return `You overrode the recommendation (${OUTCOME_LABELS[recommended].toLowerCase()}) and chose: ${outcome}.`;
  }
}
