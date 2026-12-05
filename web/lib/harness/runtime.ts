/**
 * The process-wide runtime of the harness: real data, real libraries and the chosen language model,
 * built once on first use. Route handlers call getRuntime(); tests inject their own pieces instead.
 */
import { diskData, type HarnessData } from "./data";
import type { HarnessDeps } from "./deps";
import { resolveLlm } from "./llm-config";
import { loadRealDeps } from "./real-deps";
import type { LlmChoice } from "./run";

export interface HarnessRuntime {
  readonly deps: HarnessDeps;
  readonly data: HarnessData;
  readonly llm: LlmChoice;
}

let pending: Promise<HarnessRuntime> | undefined;

async function build(): Promise<HarnessRuntime> {
  const [deps, llm] = await Promise.all([loadRealDeps(), resolveLlm()]);
  return { deps, data: diskData(), llm };
}

/** The runtime. A failed build is not cached, so a missing artifact can be fixed without a restart. */
export function getRuntime(): Promise<HarnessRuntime> {
  pending ??= build().catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
  return pending;
}
