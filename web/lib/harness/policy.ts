/**
 * The decision policy of the playbook, and the one rule set the verifier checks any report against.
 *
 * The policy owns the decision for every planner. The verifier computes decide(assess(evidence))
 * from the evidence ledger and accepts only a report whose recommendation equals it (the one
 * exception is escalate_human where the policy says pay but the evidence is incomplete, which is
 * the safe direction). A language model chooses which checks to run and may add a labelled note;
 * it cannot change the outcome, and a differing recommendation sends the run to the playbook.
 *
 *   rule  condition (first match wins)                                  action
 *   0     no model score in the evidence (cannot assess)                escalate_human
 *   1     payee screening is a confirmed sanctions hit                  escalate_human
 *   2     at least two independent strong signal families               refer_siu
 *   3     exactly one strong family and model band critical             escalate_human
 *   4     exactly one strong family                                     request_info
 *   5     a weak reason (model band medium, unresolved name match)      request_info
 *   6     otherwise                                                     pay
 *
 * The playbook applies one rule before this table: an investigation that could not run every
 * planned check (budget spent, a tool failed) never recommends pay; it becomes rule 0.
 *
 * Never counted as strong: a ring with weak links only, a ring with a strong link but low member
 * risk, a sanctions name match contradicted by date of birth or country, a what-if score, and
 * injected text in the claim. This file reads structured tool evidence only; claim text reaches
 * it solely through the similar_claims precedent family (see injection.ts). A person approves
 * every outcome; the harness only recommends, and never denies.
 */
import type { Recommendation } from "../contracts";
import { MIN_STRONG_FAMILIES_FOR_REFERRAL } from "./constants";
import type { Assessment } from "./signals";

export interface Decision {
  readonly recommendation: Recommendation;
  readonly rule: number;
  readonly reasons: readonly string[];
}

export function decide(a: Assessment): Decision {
  if (a.score === undefined) {
    return { recommendation: "escalate_human", rule: 0, reasons: ["no model score is available, so the claim cannot be assessed"] };
  }
  if (a.sanctions === "confirmed_hit") {
    return { recommendation: "escalate_human", rule: 1, reasons: ["payee screening confirmed a sanctions hit"] };
  }
  const strong = a.strongFamilies;
  if (strong.length >= MIN_STRONG_FAMILIES_FOR_REFERRAL) {
    return { recommendation: "refer_siu", rule: 2, reasons: [`distinct strong signal families: ${strong.join(", ")}`] };
  }
  if (strong.length === 1 && a.score.out.band === "critical") {
    return {
      recommendation: "escalate_human",
      rule: 3,
      reasons: [`one strong signal (${strong[0]}) and a critical model band, but no independent corroboration`],
    };
  }
  if (strong.length === 1) {
    return { recommendation: "request_info", rule: 4, reasons: [`one strong signal (${strong[0]}) without independent corroboration`] };
  }
  if (a.weakReasons.length > 0) {
    return { recommendation: "request_info", rule: 5, reasons: [...a.weakReasons] };
  }
  return { recommendation: "pay", rule: 6, reasons: ["no strong signal and nothing that needs more information"] };
}

export interface PolicyCheck {
  readonly ok: boolean;
  readonly message: string;
}

/** The hard constraints any report must satisfy, whoever wrote it. */
export function checkAction(recommendation: Recommendation, a: Assessment): PolicyCheck {
  if (a.sanctions === "confirmed_hit" && recommendation !== "escalate_human") {
    return { ok: false, message: `a confirmed sanctions hit must go to escalate_human, not ${recommendation}` };
  }
  if (recommendation === "refer_siu" && a.strongFamilies.length < MIN_STRONG_FAMILIES_FOR_REFERRAL) {
    return {
      ok: false,
      message: `refer_siu needs ${MIN_STRONG_FAMILIES_FOR_REFERRAL} distinct strong signal families, the evidence supports ${a.strongFamilies.length}`,
    };
  }
  return { ok: true, message: `${recommendation} is allowed by the action policy` };
}
