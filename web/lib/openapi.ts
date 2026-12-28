/**
 * The OpenAPI 3.1 description of the API, generated from the same zod schemas the routes validate
 * with, so the document cannot drift from the code.
 */
import { z } from "zod";
import { InvestigateRequest, LawHit, ScreenRequest, ScreenResult, TraceEvent } from "./contracts";
import { Feedback, FeedbackDecision, FeedbackSubmission } from "./contracts/feedback";
import { LawSearchRequest } from "./law/api";
import { ScoreRequest, ScoreResponse } from "./model/api";

const schema = (type: z.ZodType, io: "input" | "output" = "output") => z.toJSONSchema(type, { io, unrepresentable: "any" });

const jsonBody = (type: z.ZodType) => ({ required: true, content: { "application/json": { schema: schema(type, "input") } } });

const reply = (description: string, type: z.ZodType, mediaType = "application/json") => ({
  description,
  content: { [mediaType]: { schema: schema(type) } },
});

const ERRORS = {
  "400": { description: "The body is not valid JSON." },
  "413": { description: "The body is over the size cap." },
  "415": { description: "The content type is not application/json." },
  "422": { description: "A field is missing or invalid. The message names it." },
  "429": { description: "Rate limit exceeded. See retry-after." },
};

const post = (summary: string, request: z.ZodType, ok: ReturnType<typeof reply>) => ({
  post: { summary, requestBody: jsonBody(request), responses: { "200": ok, ...ERRORS } },
});

const Health = z.object({
  status: z.enum(["ok", "unavailable"]),
  checks: z.record(z.string(), z.enum(["ok", "failed"])),
  planner: z.literal("playbook").describe("The planner that always works. It needs no language model."),
  llm: z.enum(["ready", "unavailable"]).describe("Whether the optional language-model planner can be chosen."),
  uptimeSec: z.number().int(),
});

export function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "ClaimScope API",
      version: "1.0.0",
      description: "Investigation harness for UK motor claims. Claims are simulated; a person approves every outcome.",
    },
    paths: {
      "/api/health": { get: { summary: "Readiness of the data artifacts", responses: { "200": reply("Ready.", Health), "503": reply("Not ready.", Health) } } },
      "/api/investigate": post(
        "Investigate one claim; the trace streams as one JSON event per line",
        InvestigateRequest,
        reply("A stream of trace events ending in the report.", TraceEvent, "application/x-ndjson"),
      ),
      "/api/score": post("Score a claim, with optional what-if overrides", ScoreRequest, reply("The scores.", ScoreResponse)),
      "/api/screen": post("Screen a payee against the UK and OFAC sanctions lists", ScreenRequest, reply("Matches and a decision.", ScreenResult)),
      "/api/law": post(
        "Search UK statutes; abstains when nothing is relevant enough",
        LawSearchRequest,
        reply("Hits, or abstained.", z.object({ hits: z.array(LawHit), abstained: z.boolean() })),
      ),
      "/api/feedback": {
        post: {
          summary: "Send a correction or a decision to the review queue",
          requestBody: jsonBody(FeedbackSubmission),
          responses: { "201": reply("Queued.", Feedback), "503": { description: "No review queue is configured on this server." }, ...ERRORS },
        },
        get: {
          summary: "List the review queue (needs the reviewer token)",
          responses: { "200": reply("The queue.", z.object({ items: z.array(Feedback) })), "401": { description: "Reviewer token missing or wrong." } },
        },
      },
      "/api/feedback/decide": post("Accept or reject a queued item (needs the reviewer token)", FeedbackDecision, reply("The item.", Feedback)),
    },
  };
}
