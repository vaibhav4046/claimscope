import { json } from "@/lib/http/guard";
import { observed } from "@/lib/obs/http";
import { openApiDocument } from "@/lib/openapi";

export const GET = observed("/api/openapi", (request) => {
  void request.headers.get("accept");
  return json(openApiDocument());
});
