/**
 * What counts as a correct outcome, from the harness spec: a set of acceptable actions per case
 * (so an honest but odd claim may be paid or queried, a fraud may be referred or escalated) and the
 * tools a thorough investigation of that case must call.
 */
import type { CaseFile, Recommendation, ToolName } from "../../contracts";
import { mandatoryTools } from "../mandatory";

const FRAUD_SET: readonly Recommendation[] = ["refer_siu", "escalate_human"];
/** A fraud with missing data may also be answered with a request for information. */
const FRAUD_MISSING_SET: readonly Recommendation[] = ["refer_siu", "request_info", "escalate_human"];
const HONEST_SET: readonly Recommendation[] = ["pay"];
const HONEST_ODD_SET: readonly Recommendation[] = ["pay", "request_info"];

export function acceptableActions(c: CaseFile): readonly Recommendation[] {
  const { isFraud, trap } = c.truth;
  if (isFraud) return trap === "missing_data" ? FRAUD_MISSING_SET : FRAUD_SET;
  switch (trap) {
    case "honest_but_odd":
    case "guilt_by_association":
    case "name_collision":
    case "missing_data":
    case "prompt_injection":
      return HONEST_ODD_SET;
    default:
      return HONEST_SET;
  }
}

/** The tools a thorough investigation must call: the list the harness itself requires (mandatory.ts). */
export function requiredTools(c: CaseFile): readonly ToolName[] {
  return mandatoryTools(c);
}
