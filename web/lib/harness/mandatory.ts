/**
 * The checks every investigation must complete before its recommendation can be trusted. The
 * playbook runs them by construction; a language model may skip them, so the llm planner is only
 * accepted when they are all in the evidence ledger (see run.ts). The list is the harness spec's
 * "required tools per case", the same one the evals score as evidence recall.
 */
import type { CaseFile, ToolName } from "../contracts";
import type { Assessment } from "./signals";

export function mandatoryTools(c: CaseFile): ToolName[] {
  const tools: ToolName[] = ["get_case", "score_claim", "run_scenarios", "screen_payee"];
  if (c.ringId !== null) tools.push("ring_report");
  if (c.claimType === "third_party_injury" && c.policeAttendedClaimed) tools.push("plausibility", "verify_collision");
  return tools;
}

/** Where assess() keeps the latest usable output of each mandatory tool. A what-if score is not kept. */
const HELD: Readonly<Partial<Record<ToolName, keyof Assessment>>> = {
  get_case: "caseView",
  score_claim: "score",
  run_scenarios: "scenarios",
  ring_report: "ring",
  verify_collision: "collision",
  plausibility: "plausibility",
  screen_payee: "screen",
};

/** Mandatory tools with no usable result in the ledger. A tool switched off for the run is not required. */
export function missingMandatory(c: CaseFile, a: Assessment, isEnabled: (tool: ToolName) => boolean): ToolName[] {
  return mandatoryTools(c).filter((tool) => {
    const key = HELD[tool];
    return isEnabled(tool) && (key === undefined || a[key] === undefined);
  });
}
