/** Wire format of POST /api/law. */
import { z } from "zod";

export const LawSearchRequest = z.object({
  query: z.string().trim().min(3).max(300),
  k: z.number().int().min(1).max(8).default(5),
});
export type LawSearchRequest = z.infer<typeof LawSearchRequest>;
