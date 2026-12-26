import { json } from "@/lib/http/guard";
import { observed } from "@/lib/obs/http";
import { renderMetrics } from "@/lib/obs/metrics";

/** Off unless CLAIMSCOPE_METRICS=1: traffic numbers are the operator's, not every visitor's. */
export const GET = observed("/api/metrics", (request) => {
  void request.headers.get("accept");
  if (process.env.CLAIMSCOPE_METRICS !== "1") return json({ error: "metrics are off" }, 404);
  return new Response(renderMetrics(), { headers: { "content-type": "text/plain; version=0.0.4", "cache-control": "no-store" } });
});
