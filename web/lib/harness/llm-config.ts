/**
 * Which language model, if any, the llm planner uses. Chosen from the environment:
 *
 *   CLAIMSCOPE_LLM_BASE_URL                     any OpenAI-compatible server, such as llama-server
 *                                               or Ollama on this machine; no key is needed there
 *   AI_GATEWAY_API_KEY or a Vercel OIDC token   the Vercel AI Gateway, model id from
 *                                               CLAIMSCOPE_LLM_MODEL (default anthropic/claude-haiku-5.5)
 *   ANTHROPIC_API_KEY                           the Anthropic API directly, same model with the
 *                                               gateway's "anthropic/" prefix removed and dots as dashes
 *   none of these                               unavailable; the investigation runs the playbook
 */
import { plannerFor } from "./llm";
import type { LlmChoice } from "./run";

export const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";

export type Env = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined): value is string => value !== undefined && value.trim() !== "";

/** A local model writes slowly and the whole investigation is one request chain. */
const LOCAL_TIMEOUT_MS = 600_000;
const LOCAL_MAX_OUTPUT_TOKENS = 2000;

const positive = (value: string | undefined, fallback: number): number => (/^[1-9]\d{0,8}$/.test(value?.trim() ?? "") ? Number(value) : fallback);

async function localPlanner(baseURL: string, env: Env): Promise<LlmChoice> {
  const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible");
  const name = present(env.CLAIMSCOPE_LLM_MODEL) ? env.CLAIMSCOPE_LLM_MODEL.trim() : "local-model";
  const provider = createOpenAICompatible({
    name: "local",
    baseURL,
    ...(present(env.CLAIMSCOPE_LLM_API_KEY) ? { apiKey: env.CLAIMSCOPE_LLM_API_KEY } : {}),
  });
  return {
    kind: "ready",
    planner: plannerFor(provider(name), name, {
      answer: "text",
      timeoutMs: positive(env.CLAIMSCOPE_LLM_TIMEOUT_MS, LOCAL_TIMEOUT_MS),
      maxOutputTokens: positive(env.CLAIMSCOPE_LLM_MAX_TOKENS, LOCAL_MAX_OUTPUT_TOKENS),
      // Reasoning traces cost local models most of their time and add nothing the harness reads.
      providerOptions: { local: { chat_template_kwargs: { enable_thinking: false } } },
    }),
  };
}

/** The id Anthropic's own API expects for a gateway model id. */
export function anthropicModelId(gatewayId: string): string {
  return gatewayId.replace(/^anthropic\//, "").replaceAll(".", "-");
}

export async function resolveLlm(env: Env = process.env): Promise<LlmChoice> {
  if (present(env.CLAIMSCOPE_LLM_BASE_URL)) return localPlanner(env.CLAIMSCOPE_LLM_BASE_URL.trim(), env);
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
  return { kind: "unavailable", reason: "no CLAIMSCOPE_LLM_BASE_URL, AI_GATEWAY_API_KEY, Vercel OIDC token or ANTHROPIC_API_KEY is set" };
}
