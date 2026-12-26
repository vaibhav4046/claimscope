/**
 * Request tracing for the route handlers: every request gets a trace id (taken from a W3C
 * traceparent header when the caller sends one), returns it in x-trace-id, and leaves one log line
 * and one latency observation.
 */
import { randomBytes } from "node:crypto";
import { log } from "./log";
import { count, observeMs } from "./metrics";

const TRACEPARENT = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;

export const newId = (bytes: number): string => randomBytes(bytes).toString("hex");

export function traceIdFrom(request: Request): string {
  const sent = TRACEPARENT.exec(request.headers.get("traceparent") ?? "")?.[1];
  return sent !== undefined && !/^0+$/.test(sent) ? sent : newId(16);
}

export type Handler = (request: Request, traceId: string) => Promise<Response> | Response;

/** For a streamed reply the time logged is the time to the first byte; the stream logs its own end. */
export function observed(route: string, handler: Handler): (request: Request) => Promise<Response> {
  return async (request) => {
    const traceId = traceIdFrom(request);
    const started = performance.now();
    const response = await handler(request, traceId);
    const ms = Math.round((performance.now() - started) * 10) / 10;
    const status = String(response.status);
    count("claimscope_http_requests_total", { route, status });
    observeMs("claimscope_http_request_duration_ms", ms, { route });
    // The handler has already logged the cause of a 5xx as an error; this line is the request record.
    log(response.status >= 500 ? "warn" : "info", "request", { route, method: request.method, status: response.status, ms, trace_id: traceId });
    response.headers.set("x-trace-id", traceId);
    return response;
  };
}
