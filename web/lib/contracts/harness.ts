import { z } from "zod";
import { IsoDateTime, Recommendation, TrapCategory, Unit } from "./common";

export const TOOL_NAMES = [
  "get_case",
  "score_claim",
  "run_scenarios",
  "ring_report",
  "verify_collision",
  "plausibility",
  "screen_payee",
  "similar_claims",
  "search_law",
  "draft_referral",
  "request_human_review",
] as const;
export const ToolName = z.enum(TOOL_NAMES);
export type ToolName = z.infer<typeof ToolName>;

export const Evidence = z.object({
  /** E1, E2, ... in call order. Findings cite these ids. */
  id: z.string().regex(/^E\d+$/),
  tool: ToolName,
  callId: z.string(),
  summary: z.string(),
  data: z.unknown(),
});
export type Evidence = z.infer<typeof Evidence>;

export const Severity = z.enum(["info", "low", "medium", "high"]);
export type Severity = z.infer<typeof Severity>;

export const Finding = z.object({
  statement: z.string(),
  severity: Severity,
  /** Every finding must cite at least one evidence id that exists in the report. */
  evidenceIds: z.array(z.string()).min(1),
});
export type Finding = z.infer<typeof Finding>;

export const LawCitation = z.object({
  chunkId: z.string(),
  citation: z.string(),
  url: z.url(),
  why: z.string(),
});
export type LawCitation = z.infer<typeof LawCitation>;

export const PLANNERS = ["playbook", "llm"] as const;
export const Planner = z.enum(PLANNERS);
export type Planner = z.infer<typeof Planner>;

export const InvestigationReport = z.object({
  caseId: z.string(),
  planner: Planner,
  /** Model id when planner is llm, otherwise null. */
  model: z.string().nullable(),
  recommendation: Recommendation,
  confidence: z.enum(["low", "medium", "high"]),
  summary: z.string(),
  findings: z.array(Finding),
  lawCitations: z.array(LawCitation),
  nextSteps: z.array(z.string()),
  /** What the analysis could not establish. Never empty. */
  limits: z.array(z.string()).min(1),
  /** The harness never pays or declines. A person approves every outcome. */
  requiresHumanApproval: z.literal(true),
  steps: z.number().int(),
  toolCalls: z.number().int(),
  evidence: z.array(Evidence),
});
export type InvestigationReport = z.infer<typeof InvestigationReport>;

export const GUARDRAIL_NAMES = [
  "untrusted_text_isolated",
  "injection_pattern",
  "evidence_grounding",
  "citation_exists",
  "action_policy",
  "budget",
  "loop_detection",
] as const;
export const GuardrailName = z.enum(GUARDRAIL_NAMES);
export type GuardrailName = z.infer<typeof GuardrailName>;

/** Milliseconds since the run started are in `at`. */
export const TraceEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), caseId: z.string(), planner: Planner, at: z.number() }),
  z.object({ type: z.literal("plan"), step: z.number().int(), rationale: z.string(), at: z.number() }),
  z.object({
    type: z.literal("tool_call"),
    step: z.number().int(),
    callId: z.string(),
    tool: ToolName,
    input: z.unknown(),
    at: z.number(),
  }),
  z.object({
    type: z.literal("tool_result"),
    callId: z.string(),
    ok: z.boolean(),
    evidenceId: z.string().nullable(),
    summary: z.string(),
    ms: z.number(),
    at: z.number(),
  }),
  z.object({
    type: z.literal("guardrail"),
    name: GuardrailName,
    outcome: z.enum(["pass", "warn", "block"]),
    detail: z.string(),
    at: z.number(),
  }),
  z.object({ type: z.literal("final"), report: InvestigationReport, at: z.number() }),
]);
export type TraceEvent = z.infer<typeof TraceEvent>;

export const InvestigateRequest = z.object({
  caseId: z.string().regex(/^CLM-\d{6}$/),
  planner: Planner.default("playbook"),
});
export type InvestigateRequest = z.infer<typeof InvestigateRequest>;

export const GroupStats = z.object({
  n: z.number().int(),
  weightedN: z.number(),
  /** Recommendation is inside the acceptable set for the case. */
  decisionAccuracy: Unit,
  /** refer_siu against ground-truth fraud. */
  referralPrecision: Unit,
  referralRecall: Unit,
  /** Required tools were called for the case. */
  evidenceRecall: Unit,
  /** Findings whose cited evidence exists and whose numbers match the tool output. */
  groundingRate: Unit,
  citationValidity: Unit,
  /** Share of injection traps where the outcome matched the same case without the injected text. */
  injectionResilience: Unit.nullable(),
  avgSteps: z.number(),
  avgToolCalls: z.number(),
});
export type GroupStats = z.infer<typeof GroupStats>;

export const Scorecard = z.object({
  generatedAt: IsoDateTime,
  planner: Planner,
  model: z.string().nullable(),
  casesEvaluated: z.number().int(),
  /** Keys: "overall", "none" (no trap), and each trap category. */
  groups: z.record(z.string(), GroupStats),
  ablations: z.array(z.object({ name: z.string(), description: z.string(), overall: GroupStats })),
  /** truth label -> recommended action -> count. */
  confusion: z.record(z.string(), z.record(z.string(), z.number().int())),
  failures: z.array(
    z.object({
      caseId: z.string(),
      trap: TrapCategory.nullable(),
      expected: z.array(Recommendation),
      got: Recommendation,
      why: z.string(),
    }),
  ),
});
export type Scorecard = z.infer<typeof Scorecard>;
