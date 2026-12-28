import { loadSanctions } from "@/lib/aml";
import { getCases } from "@/lib/data";
import { resolveLlm } from "@/lib/harness/llm-config";
import { json } from "@/lib/http/guard";
import { loadLaw } from "@/lib/law";
import { loadModel } from "@/lib/model";
import { dataDir } from "@/lib/data";
import { log } from "@/lib/obs/log";
import { observed } from "@/lib/obs/http";

const CHECKS = {
  cases: () => getCases(),
  model: () => loadModel(),
  law: () => loadLaw(dataDir()),
  sanctions: () => loadSanctions(),
} as const;

/** Ready means every artifact the API reads loads and passes its contract. */
export const GET = observed("/api/health", async (request, traceId) => {
  // Reading the request keeps this handler dynamic, so it is never answered from the build.
  void request.headers.get("accept");
  const checks: Record<string, "ok" | "failed"> = {};
  for (const [name, check] of Object.entries(CHECKS)) {
    try {
      check();
      checks[name] = "ok";
    } catch (error) {
      checks[name] = "failed";
      log("error", "health check failed", { trace_id: traceId, check: name, error: String(error).slice(0, 300) });
    }
  }
  const ready = Object.values(checks).every((c) => c === "ok");
  const llm = (await resolveLlm()).kind;
  // The playbook needs no model, so an unavailable language model is not a fault.
  return json({ status: ready ? "ok" : "unavailable", checks, planner: "playbook", llm, uptimeSec: Math.round(process.uptime()) }, ready ? 200 : 503);
});
