/**
 * The tool registry. Lookup by name is typed, so `TOOLS.score_claim.output` is the score schema,
 * and `lookupTool` accepts any string because a model may name a tool that does not exist.
 */
import type { z } from "zod";
import { ToolName } from "../../contracts";
import { draftReferralTool, requestHumanReviewTool } from "./actions";
import { plausibilityTool, verifyCollisionTool } from "./checks";
import { getCaseTool } from "./case";
import { searchLawTool, similarClaimsTool } from "./knowledge";
import { ringReportTool, screenPayeeTool } from "./network";
import { runScenariosTool, scoreClaimTool } from "./scoring";
import type { Tool } from "./types";

export const TOOLS = {
  get_case: getCaseTool,
  score_claim: scoreClaimTool,
  run_scenarios: runScenariosTool,
  ring_report: ringReportTool,
  verify_collision: verifyCollisionTool,
  plausibility: plausibilityTool,
  screen_payee: screenPayeeTool,
  similar_claims: similarClaimsTool,
  search_law: searchLawTool,
  draft_referral: draftReferralTool,
  request_human_review: requestHumanReviewTool,
} satisfies Record<ToolName, Tool>;

export type ToolOutputs = { [N in ToolName]: z.infer<(typeof TOOLS)[N]["output"]> };

/** A registered tool, or undefined for a name the registry does not know. */
export function lookupTool(name: string): Tool | undefined {
  const parsed = ToolName.safeParse(name);
  return parsed.success ? TOOLS[parsed.data] : undefined;
}

export const TOOL_LIST: readonly Tool[] = Object.values(TOOLS);

export type { Tool, ToolContext, ToolRun } from "./types";
export { ToolError } from "./types";
