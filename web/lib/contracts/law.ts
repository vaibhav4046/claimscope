import { z } from "zod";
import { IsoDate, IsoDateTime } from "./common";

export const LawChunk = z.object({
  /** Stable id such as "ukpga-2006-35:s.2". */
  id: z.string(),
  actId: z.string(),
  actTitle: z.string(),
  /** Human citation such as "Fraud Act 2006, s.2". */
  citation: z.string(),
  /** Part and heading breadcrumb. */
  path: z.array(z.string()),
  heading: z.string(),
  text: z.string(),
  url: z.url(),
  /** Date the revised text was retrieved. */
  retrievedOn: IsoDate,
});
export type LawChunk = z.infer<typeof LawChunk>;

/** BM25 over stemmed tokens. Tokenisation and stemming must match between Python and TypeScript. */
export const LawIndex = z.object({
  version: z.string(),
  builtAt: IsoDateTime,
  params: z.object({ k1: z.number(), b: z.number() }),
  docCount: z.number().int(),
  avgDocLength: z.number(),
  docLengths: z.array(z.number().int()),
  /** term -> [[docIndex, termFrequency], ...]. docIndex is the position in law_chunks.json. */
  postings: z.record(z.string(), z.array(z.tuple([z.number().int(), z.number().int()]))),
  acts: z.array(z.object({ actId: z.string(), title: z.string(), url: z.url(), licence: z.string() })),
});
export type LawIndex = z.infer<typeof LawIndex>;

export const LawHit = z.object({
  chunkId: z.string(),
  citation: z.string(),
  heading: z.string(),
  url: z.url(),
  score: z.number(),
  snippet: z.string(),
  matchedTerms: z.array(z.string()),
});
export type LawHit = z.infer<typeof LawHit>;
