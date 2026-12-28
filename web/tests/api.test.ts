/** The operational routes on the committed artifacts: readiness, tracing, metrics and the API document. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as health } from "../app/api/health/route";
import { GET as metrics } from "../app/api/metrics/route";
import { openApiDocument } from "../lib/openapi";
import { traceIdFrom } from "../lib/obs/http";

const get = (path: string, headers: Record<string, string> = {}): Request => new Request(`http://localhost${path}`, { headers });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  it("is ready with the committed artifacts and returns the caller's trace id", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const trace = "4bf92f3577b34da6a3ce929d0e0e4736";
    const response = await health(get("/api/health", { traceparent: `00-${trace}-00f067aa0ba902b7-01` }));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-trace-id")).toBe(trace);
    expect(await response.json()).toMatchObject({ status: "ok", checks: { cases: "ok", model: "ok", law: "ok", sanctions: "ok" } });
  });

  it("says the investigator works without a language model, so 'unavailable' is not read as a fault", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    for (const name of ["CLAIMSCOPE_LLM_BASE_URL", "AI_GATEWAY_API_KEY", "VERCEL_OIDC_TOKEN", "ANTHROPIC_API_KEY"]) vi.stubEnv(name, "");
    const response = await health(get("/api/health"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", planner: "playbook", llm: "unavailable" });
  });
});

describe("trace ids", () => {
  it("replaces a missing, malformed or all-zero traceparent", () => {
    for (const traceparent of ["", "nonsense", `00-${"0".repeat(32)}-00f067aa0ba902b7-01`]) {
      const id = traceIdFrom(get("/", traceparent ? { traceparent } : {}));
      expect(id).toMatch(/^[0-9a-f]{32}$/);
      expect(id).not.toBe("0".repeat(32));
    }
  });
});

describe("GET /api/metrics", () => {
  it("is off by default and renders counters when on", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect((await metrics(get("/api/metrics"))).status).toBe(404);
    vi.stubEnv("CLAIMSCOPE_METRICS", "1");
    const text = await (await metrics(get("/api/metrics"))).text();
    expect(text).toContain('claimscope_http_requests_total{route="/api/metrics",status="404"} 1');
    expect(text).toContain('claimscope_http_request_duration_ms_bucket{route="/api/metrics",le="+Inf"}');
  });
});

describe("the API document", () => {
  it("describes every route from the schemas the routes validate with", () => {
    const document = openApiDocument();
    expect(Object.keys(document.paths).sort()).toEqual([
      "/api/feedback",
      "/api/feedback/decide",
      "/api/health",
      "/api/investigate",
      "/api/law",
      "/api/score",
      "/api/screen",
    ]);
    expect(JSON.stringify(document)).toContain('"caseId"');
  });
});
