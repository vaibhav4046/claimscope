import { listFeedback, submitFeedback } from "@/lib/feedback/handlers";
import { observed } from "@/lib/obs/http";

export const POST = observed("/api/feedback", (request) => submitFeedback(request));
export const GET = observed("/api/feedback", (request) => listFeedback(request));
