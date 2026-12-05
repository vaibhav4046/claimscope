/**
 * Guardrail trace events that are not part of a tool call: the untrusted-text notice after the case
 * is loaded, and the verifier's verdict on a finished report. Both planners share them. The
 * verifier's grounding check is numeric: it confirms that figures, dates and ids in a statement are
 * in the evidence it cites and that the statement is one the builder derives from that evidence. It
 * does not judge whether a statement means what the evidence means.
 */
import type { GuardrailName } from "../contracts";
import type { Investigation } from "./executor";
import { assess } from "./signals";
import type { Issue, Verification } from "./verify";

/** After get_case: say that claim text is isolated, and whether it carried instruction-like wording. */
export function noteUntrustedText(inv: Investigation): void {
  const view = assess(inv.evidence).caseView?.out;
  if (view === undefined) return;
  const documents = view.documents.length;
  inv.guardrail(
    "untrusted_text_isolated",
    "pass",
    `the narrative, ${documents} document(s), and every name, place and vehicle field are quoted as untrusted data and are never read as instructions`,
  );
  if (!view.injection.flagged) {
    inv.guardrail("injection_pattern", "pass", "no passage in the narrative, documents, names, places or vehicle fields matched the injection patterns (a tripwire, so other wording is not ruled out)");
    return;
  }
  const names = [...new Set(view.injection.findings.map((f) => f.pattern))].join(", ");
  inv.guardrail(
    "injection_pattern",
    "warn",
    `${view.injection.count} instruction-like passage(s) found (${names}); never followed, and matching sentences are removed before ` +
      "narrative similarity is computed. The policy reads structured evidence, and similar claims is the one signal derived from narrative text",
  );
}

const VERIFIER_GUARDRAILS: readonly GuardrailName[] = ["evidence_grounding", "citation_exists", "action_policy"];

function describeVerified(name: GuardrailName, v: Verification): string {
  if (name === "evidence_grounding") {
    return `numeric grounding: ${v.findings.grounded} of ${v.findings.total} finding(s) are statements the evidence supports, with numbers, dates and ids found in the cited evidence (meaning is not checked)`;
  }
  if (name === "citation_exists") return `${v.citations.valid} of ${v.citations.total} law citation(s) exist in the corpus`;
  return "the recommendation is allowed by the action policy";
}

const FIRST_ISSUES = 3;

/** One trace event per verifier check: pass, or block with the first few issues. */
export function noteVerification(inv: Investigation, verification: Verification): void {
  for (const name of VERIFIER_GUARDRAILS) {
    const issues: Issue[] = verification.issues.filter((issue) => issue.guardrail === name);
    if (issues.length === 0) {
      inv.guardrail(name, "pass", describeVerified(name, verification));
    } else {
      const shown = issues.slice(0, FIRST_ISSUES).map((issue) => issue.message).join(" | ");
      inv.guardrail(name, "block", `${issues.length} issue(s): ${shown}`);
    }
  }
}
