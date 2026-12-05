/**
 * Which language model, if any, the llm planner uses. Chosen from the environment:
 *
 *   AI_GATEWAY_API_KEY or a Vercel OIDC token   the Vercel AI Gateway, model id from
 *                                               CLAIMSCOPE_LLM_MODEL (default anthropic/claude-haiku-5.5)
 *   ANTHROPIC_API_KEY                           the Anthropic API directly, same model with the
 *                                               gateway's "anthropic/" prefix removed and dots as dashes
 *   neither                                     unavailable; the investigation runs the playbook
 */
import { plannerFor } from "./llm";
import type { LlmChoice } from "./run";

export const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";

export type Env = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined): value is string => value !== undefined && value.trim() !== "";

/** The id Anthropic's own API expects for a gateway model id. */
export function anthropicModelId(gatewayId: string): string {
  return gatewayId.replace(/^anthropic\//, "").replaceAll(".", "-");
}

export async function resolveLlm(env: Env = process.env): Promise<LlmChoice> {
  const modelId = present(env.CLAIMSCOPE_LLM_MODEL) ? env.CLAIMSCOPE_LLM_MODEL.trim() : DEFAULT_MODEL;
  if (present(env.AI_GATEWAY_API_KEY) || present(env.VERCEL_OIDC_TOKEN)) {
    return { kind: "ready", planner: plannerFor(modelId, modelId) };
  }
  if (present(env.ANTHROPIC_API_KEY)) {
    const { createAnthropic } = await import("@ai-sdk/anthropic");
    const name = anthropicModelId(modelId);
    const provider = createAnthropic({ apiKey: env.ANTHROPIC_API_KEY });
    return { kind: "ready", planner: plannerFor(provider(name), name) };
  }
  return { kind: "unavailable", reason: "no AI_GATEWAY_API_KEY, Vercel OIDC token or ANTHROPIC_API_KEY is set" };
}
