/**
 * The report builder. A pure function from evidence and a decision to an InvestigationReport:
 * findings are templated from the evidence (see statements.ts), the summary and next steps contain
 * only words and numbers that come from the evidence, and the limits are never empty.
 *
 * Every planner's report is built here, so no language-model sentence can become a finding, the
 * summary, a next step or a citation: the model's text is limited to the labelled model note in the
 * limits (model-note.ts). The verifier rebuilds the templated parts from the evidence and requires
 * an exact match.
 */
import type { Evidence, InvestigationReport, LawCitation, Planner, Recommendation } from "../contracts";
import type { Decision } from "./policy";
import { fmtNum, fmtProbability } from "./numfmt";
import { assess, type Assessment, type FamilyId } from "./signals";
import { buildFindings } from "./statements";
import type { SearchLawOutput } from "./tools/knowledge";

export interface ReportInput {
  readonly caseId: string;
  readonly planner: Planner;
  readonly model: string | null;
  readonly decision: Decision;
  readonly evidence: readonly Evidence[];
  readonly steps: number;
  readonly toolCalls: number;
  /** Extra limits to state, such as why an investigation could not finish. */
  readonly notes?: readonly string[];
}

const MAX_CITATIONS = 3;

const FAMILY_STEP: Record<FamilyId, string> = {
  claim_features: "Review the claim file and the model's top drivers.",
  network: "Compare the contact, bank and vehicle details shared across the linked claims.",
  external_record: "Ask the claimant for the police reference and confirm the incident with the force.",
  plausibility: "Request statements and medical evidence for each injured occupant.",
  precedent: "Compare the narrative with the linked precedent claims for shared wording.",
};

export function nextStepsFor(recommendation: Recommendation, a: Assessment): string[] {
  const approval = "A person approves or overrides this recommendation; nothing is paid or declined automatically.";
  const byFamily = a.strongFamilies.map((family) => FAMILY_STEP[family]);
  switch (recommendation) {
    case "refer_siu":
      return ["Open a special investigations referral using the draft referral.", ...byFamily, "Hold payment until the investigator decides.", approval];
    case "escalate_human":
      return [
        a.sanctions === "confirmed_hit"
          ? "Pass to the financial crime team to confirm identity before any payment."
          : "A senior handler reviews the full file before any decision.",
        ...byFamily,
        approval,
      ];
    case "request_info":
      return [
        a.sanctions === "unresolved_review"
          ? "Obtain the payee's date of birth and country to settle the sanctions name match."
          : "Request supporting documents and a clearer account of the loss.",
        ...byFamily,
        approval,
      ];
    case "pay":
      return ["Proceed to the standard payment approval.", approval];
  }
}

export function limitsFor(a: Assessment, notes: readonly string[]): string[] {
  const limits = [
    "Claims, documents and labels are simulated, so the score benchmarks injected patterns and is not a real-world fraud rate.",
    "The harness recommends only; a person approves every outcome.",
  ];
  if (a.collision !== undefined && !a.collision.out.applicable) {
    limits.push("STATS19 holds injury collisions only, so a missing record says nothing about this claim.");
  }
  if (a.ring?.out.inRing) limits.push("Shared details link claims but do not prove collusion.");
  if (a.sanctions === "name_collision" || a.sanctions === "unresolved_review") {
    limits.push("Name screening cannot establish identity without a matching date of birth or country.");
  }
  if (a.score?.out.conformal === "uncertain") limits.push("The model is uncertain about this claim.");
  for (const gap of missingEvidence(a)) limits.push(`${gap} was not gathered, so this recommendation rests on less evidence.`);
  return [...limits, ...notes];
}

/** Evidence the case called for but the run did not collect. */
export function missingEvidence(a: Assessment): string[] {
  const view = a.caseView?.out;
  const injuryWithPolice = view?.claimType === "third_party_injury" && view.policeAttendedClaimed;
  const wanted: Array<[boolean, unknown, string]> = [
    [true, a.score, "The model score"],
    [true, a.scenarios, "The rule scenarios check"],
    [true, a.screen, "Payee screening"],
    [(view?.ringId ?? null) !== null, a.ring, "The ring report"],
    [injuryWithPolice === true, a.collision, "The collision check"],
    [injuryWithPolice === true, a.plausibility, "The occupancy check"],
  ];
  return wanted.filter(([needed, got]) => needed && got === undefined).map(([, , label]) => label);
}

function confidenceFor(decision: Decision, a: Assessment): InvestigationReport["confidence"] {
  switch (decision.recommendation) {
    case "refer_siu":
      return a.strongFamilies.length >= 3 ? "high" : "medium";
    case "escalate_human":
      return decision.rule === 1 ? "high" : "low";
    case "request_info":
      return "medium";
    case "pay":
      return a.score?.out.band === "low" && a.weakReasons.length === 0 ? "high" : "medium";
  }
}

type LawHit = SearchLawOutput["hits"][number];

/**
 * A citation is always derived from a hit that search_law returned, and its `why` is fixed text with
 * the hit's score. The query is left out on purpose: with the llm planner it is model-written text.
 * The verifier rebuilds this and requires an exact match, so a citation cannot carry free text.
 */
export function lawCitationFor(hit: LawHit): LawCitation {
  return {
    chunkId: hit.chunkId,
    citation: hit.citation,
    url: hit.url,
    why: `Matched by the statute search (relevance score ${fmtNum(hit.score)}).`,
  };
}

function citationsFor(a: Assessment): LawCitation[] {
  return (a.law?.out.hits ?? []).slice(0, MAX_CITATIONS).map(lawCitationFor);
}

export function summaryFor(decision: Decision, a: Assessment): string {
  const probability = a.score === undefined ? "" : ` Calibrated fraud probability ${fmtProbability(a.score.out.probability)}.`;
  return `Recommend ${decision.recommendation}: ${decision.reasons.join("; ")}.${probability}`;
}

export function buildReport(input: ReportInput): InvestigationReport {
  const a = assess(input.evidence);
  const { decision } = input;
  return {
    caseId: input.caseId,
    planner: input.planner,
    model: input.model,
    recommendation: decision.recommendation,
    confidence: confidenceFor(decision, a),
    summary: summaryFor(decision, a),
    findings: buildFindings(a),
    lawCitations: decision.recommendation === "refer_siu" || decision.recommendation === "escalate_human" ? citationsFor(a) : [],
    nextSteps: nextStepsFor(decision.recommendation, a),
    limits: limitsFor(a, input.notes ?? []),
    requiresHumanApproval: true,
    steps: input.steps,
    toolCalls: input.toolCalls,
    evidence: [...input.evidence],
  };
}
