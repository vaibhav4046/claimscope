import { decideFeedback } from "@/lib/feedback/handlers";
import { observed } from "@/lib/obs/http";

export const POST = observed("/api/feedback/decide", (request) => decideFeedback(request));
