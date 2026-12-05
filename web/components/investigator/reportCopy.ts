import type { InvestigationReport, Planner, Recommendation, Severity } from "@/lib/contracts";

/** Plain-English wording for the report, shared by the timeline, the report and the decision bar. */

export const RECOMMENDATION_LABELS: Record<Recommendation, string> = {
  pay: "Recommend paying",
  request_info: "Recommend requesting more information",
  refer_siu: "Recommend referral to the special investigations unit",
  escalate_human: "Escalate to a senior handler",
};

/** The outcome as a noun phrase, for the override choice and the confirmation sentence. */
export const OUTCOME_LABELS: Record<Recommendation, string> = {
  pay: "Pay the claim",
  request_info: "Request more information",
  refer_siu: "Refer to the special investigations unit",
  escalate_human: "Escalate to a senior handler",
};

export const PLANNER_LABELS: Record<Planner, string> = { playbook: "Playbook", llm: "LLM" };

export const CONFIDENCE_WORDS: Record<InvestigationReport["confidence"], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

/** Four steps, so severity reads from the fill count and the word, never from colour alone. */
export const SEVERITY_LEVEL: Record<Severity, { label: string; filled: number }> = {
  info: { label: "Info", filled: 1 },
  low: { label: "Low", filled: 2 },
  medium: { label: "Medium", filled: 3 },
  high: { label: "High", filled: 4 },
};

export function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "null";
}

/**
 * Law citations come from the report, which an LLM planner can shape. Only https links on
 * legislation.gov.uk become anchors; anything else is shown as text, so a report can never plant
 * a javascript: or look-alike link.
 */
export function safeLegislationUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    const trusted = host === "legislation.gov.uk" || host.endsWith(".legislation.gov.uk");
    return parsed.protocol === "https:" && trusted ? parsed.href : null;
  } catch {
    return null;
  }
}
