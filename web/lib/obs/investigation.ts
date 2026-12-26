/**
 * Spans for one investigation, read from the trace events the harness already emits: a log line and
 * a latency observation per tool call, and one summary when the report is filed.
 */
import type { TraceEvent } from "../contracts";
import { newId } from "./http";
import { log } from "./log";
import { count, observeMs } from "./metrics";

export function investigationObserver(traceId: string): (event: TraceEvent) => void {
  const tools = new Map<string, string>();
  let blocked = 0;
  return (event) => {
    if (event.type === "tool_call") tools.set(event.callId, event.tool);
    else if (event.type === "tool_result") {
      const tool = tools.get(event.callId) ?? "unknown";
      count("claimscope_tool_calls_total", { tool, ok: String(event.ok) });
      observeMs("claimscope_tool_duration_ms", event.ms, { tool });
      log("info", "span", { trace_id: traceId, span_id: newId(8), name: `tool.${tool}`, ok: event.ok, ms: event.ms });
    } else if (event.type === "guardrail" && event.outcome === "block") {
      blocked += 1;
      count("claimscope_guardrail_blocks_total", { name: event.name });
    } else if (event.type === "final") {
      const { report } = event;
      count("claimscope_investigations_total", { planner: report.planner, recommendation: report.recommendation });
      observeMs("claimscope_investigation_duration_ms", event.at, { planner: report.planner });
      log("info", "investigation", {
        trace_id: traceId,
        case_id: report.caseId,
        planner: report.planner,
        model: report.model,
        recommendation: report.recommendation,
        steps: report.steps,
        tool_calls: report.toolCalls,
        guardrail_blocks: blocked,
        ms: event.at,
      });
    }
  };
}
