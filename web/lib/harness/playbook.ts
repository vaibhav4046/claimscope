/**
 * The deterministic playbook planner. It is always available and gives the same trace for the same
 * claim: fixed investigation steps (skipped, with a trace line, when the case does not need them),
 * then the decision policy in policy.ts, then the follow-up action that policy calls for.
 *
 * It calls tools only through the Investigation, so the budgets, validation, retry and loop
 * detection apply to it exactly as they do to the LLM planner.
 */
import type { Scenario, ScenarioCode, ToolName } from "../contracts";
import { noteUntrustedText } from "./guardrails";
import { decide, type Decision } from "./policy";
import { assess, type Assessment } from "./signals";
import type { Investigation } from "./executor";
import type { GetCaseOutput } from "./tools/case";
import { REVIEW_REASONS } from "./tools/actions";

type PlannedCall = readonly [ToolName, unknown];

interface Step {
  readonly rationale: string;
  /** What to say when the case does not need this step. */
  readonly skipped: string;
  /** The calls this step makes, given what the case view says (undefined when get_case failed). */
  calls(view: GetCaseOutput | undefined, caseId: string): readonly PlannedCall[];
}

const asksPolice = (v: GetCaseOutput | undefined): boolean =>
  v === undefined || (v.claimType === "third_party_injury" && v.policeAttendedClaimed);

export const STEPS: readonly Step[] = [
  {
    rationale: "Load the claim, so later steps know its type, ring and whether police attendance was claimed.",
    skipped: "",
    calls: (_view, caseId) => [["get_case", { caseId }]],
  },
  {
    rationale: "Score the claim with the model and run the fixed fraud scenarios.",
    skipped: "",
    calls: () => [["score_claim", {}], ["run_scenarios", {}]],
  },
  {
    rationale: "Screen the payee name against the sanctions lists.",
    skipped: "",
    calls: () => [["screen_payee", {}]],
  },
  {
    rationale: "Check the claim's ring: which claims share its contact, bank or vehicle details.",
    skipped: "The claim is not in a ring, so no ring report is needed.",
    calls: (view) => (view === undefined || view.ringId !== null ? [["ring_report", {}]] : []),
  },
  {
    rationale: "Check the claimed police attendance against STATS19, and the injured count against the occupants.",
    skipped: "The claim does not assert police attendance for an injury, so there is no external record to check.",
    calls: (view) => [
      ...(asksPolice(view) ? ([["verify_collision", {}]] as const) : []),
      ...(view === undefined || view.vehicle.injuredCount > 0 ? ([["plausibility", {}]] as const) : []),
    ],
  },
  {
    rationale: "Compare the narrative with labelled precedent claims from the train split.",
    skipped: "",
    calls: () => [["similar_claims", {}]],
  },
];

/** Statute search terms per scenario. The corpus is UK fraud, insurance and road traffic law. */
const LAW_QUERY: Record<ScenarioCode, string> = {
  early_claim: "insurer remedies for fraudulent claim",
  amount_outlier: "dishonestly makes a false representation to make a gain",
  phantom_occupants: "dishonestly makes a false representation to make a gain",
  collision_not_found: "dishonestly makes a false representation to make a gain",
  shared_contact_cluster: "conspiracy arrangements facilitating retention of criminal property",
  repairer_hotspot: "insurer remedies for fraudulent claim",
  solicitor_hotspot: "whiplash injury tariff damages",
  repeat_claimant: "insurer remedies for fraudulent claim",
  narrative_duplicate: "dishonestly makes a false representation to make a gain",
  identity_mismatch: "dishonestly makes a false representation to make a gain",
  tariff_boundary: "whiplash injury tariff damages",
  late_reporting: "insurer remedies for fraudulent claim",
  night_low_speed: "dishonestly makes a false representation to make a gain",
};

const MAX_LAW_QUERIES = 2;

/** One or two queries, from the strongest fired scenarios. */
export function lawQueries(scenarios: readonly Scenario[]): string[] {
  const fired = scenarios.filter((s) => s.fired).sort((a, b) => b.severity - a.severity);
  return [...new Set(fired.map((s) => LAW_QUERY[s.code]))].slice(0, MAX_LAW_QUERIES);
}

/** What the baseline in the evals does: refer on a high model band, with no corroboration rule. */
export function bandOnlyDecision(a: Assessment): Decision {
  const band = a.score?.out.band;
  if (band === undefined) return { recommendation: "escalate_human", rule: 0, reasons: ["no model score is available"] };
  if (band === "critical" || band === "high") return { recommendation: "refer_siu", rule: 2, reasons: [`model band ${band}`] };
  if (band === "medium") return { recommendation: "request_info", rule: 5, reasons: ["model band medium"] };
  return { recommendation: "pay", rule: 6, reasons: ["model band low"] };
}

export interface PlaybookOptions {
  /** Replace the decision policy. The evals use it for the model-only baseline. */
  readonly policy?: (a: Assessment) => Decision;
}

/** Planned calls that could not run for a reason other than being switched off. */
type Gaps = string[];

async function runSteps(inv: Investigation, caseId: string): Promise<Gaps> {
  const gaps: Gaps = [];
  for (const step of STEPS) {
    const view = assess(inv.evidence).caseView?.out;
    const planned = step.calls(view, caseId);
    if (planned.length === 0) {
      inv.annotate(`Skipped: ${step.skipped}`);
      continue;
    }
    const wanted = planned.filter(([tool]) => inv.isEnabled(tool));
    if (wanted.length === 0) continue; // every tool of this step is switched off for this run
    if (!inv.step(step.rationale)) {
      gaps.push(`the step budget ran out before ${wanted.map(([tool]) => tool).join(", ")}`);
      return gaps;
    }
    for (const [tool, input] of wanted) {
      const result = await inv.ensure(tool, input);
      if (!result.ok) gaps.push(`${tool} could not run (${result.reason})`);
      if (tool === "get_case" && result.ok) noteUntrustedText(inv);
    }
  }
  return gaps;
}

function reviewReason(decision: Decision): (typeof REVIEW_REASONS)[number] {
  if (decision.rule === 1) return "sanctions_hit";
  if (decision.rule === 3) return "single_strong_signal";
  return "insufficient_evidence";
}

async function followUp(inv: Investigation, decision: Decision): Promise<void> {
  const { recommendation } = decision;
  const a = assess(inv.evidence);
  const queries = lawQueries(a.scenarios?.out.scenarios ?? []);
  const wantsLaw = (recommendation === "refer_siu" || recommendation === "escalate_human") && queries.length > 0;
  if (wantsLaw && inv.isEnabled("search_law") && inv.step("Look up statutes that bear on the fired scenarios, for the report's citations.")) {
    await inv.ensure("search_law", { queries });
  }
  if (recommendation === "refer_siu" && inv.step("Draft the special investigations referral from the evidence.")) {
    await inv.ensure("draft_referral", {});
  }
  if (recommendation === "escalate_human" && inv.step("Queue the case for a person to review.")) {
    await inv.ensure("request_human_review", { reason: reviewReason(decision) });
  }
}

/** An investigation that could not run every planned check never recommends payment. */
function withGaps(decision: Decision, gaps: Gaps): Decision {
  if (gaps.length === 0 || decision.recommendation !== "pay") return decision;
  return { recommendation: "escalate_human", rule: 0, reasons: [`the investigation is incomplete (${gaps[0]}), so payment cannot be recommended`] };
}

/** Run the playbook and return the decision. The caller builds and verifies the report. */
export async function runPlaybook(inv: Investigation, options: PlaybookOptions = {}): Promise<Decision> {
  inv.beginPhase();
  const gaps = await runSteps(inv, inv.caseFile.id);
  const decision = withGaps((options.policy ?? decide)(assess(inv.evidence)), gaps);
  inv.annotate(`Decision rule ${decision.rule}: ${decision.recommendation}. ${decision.reasons.join("; ")}.`);
  await followUp(inv, decision);
  return decision;
}
