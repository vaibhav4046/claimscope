/**
 * Statute retrieval and abstention, measured for the shipped search and the plain baseline.
 * Questions split by id exactly as the pipeline does (law/evaluation.py): an id whose trailing
 * number divides by 3 is held out; every retrieval setting was chosen on the other questions.
 */
import { z } from "zod";
import type { LawChunk } from "@/lib/contracts";
import { searchData, type LawData } from "@/lib/law/search";
import { plainBm25 } from "./plain-bm25";
import { estimate, hitAt, ndcgAt, percentile, reciprocalRank, type Estimate } from "./stats";

export const LawQuestion = z.object({
  id: z.string(),
  kind: z.string(),
  question: z.string(),
  goldChunkIds: z.array(z.string()),
  answerable: z.boolean(),
});
export type LawQuestion = z.infer<typeof LawQuestion>;

const HELD_OUT_DIVISOR = 3;

export function isHeldOut(id: string): boolean {
  const match = /\d+$/.exec(id);
  if (match === null) throw new Error(`question id ${id} does not end in a number`);
  return Number(match[0]) % HELD_OUT_DIVISOR === 0;
}

export interface Retriever {
  /** Every candidate chunk id, best first, without the abstain gate. */
  rank(query: string): readonly string[];
  /** The call the product makes (top 5). Its time is the latency reported. */
  abstains(query: string): boolean;
}

export function shippedRetriever(data: LawData): Retriever {
  const ungated: LawData = { ...data, abstainScore: Number.NEGATIVE_INFINITY };
  return {
    rank: (query) => searchData(ungated, query, data.chunks.length).hits.map((h) => h.chunkId),
    abstains: (query) => searchData(data, query, 5).abstained,
  };
}

export function baselineRetriever(chunks: readonly LawChunk[]): Retriever {
  const rank = plainBm25(chunks);
  return { rank, abstains: (query) => rank(query).length === 0 };
}

export interface RetrievalReport {
  readonly answerable: number;
  readonly outOfScope: number;
  readonly recallAt1: Estimate;
  readonly recallAt5: Estimate;
  readonly mrr: Estimate;
  readonly ndcgAt5: Estimate;
  /** Share of out-of-scope questions the search refused to answer. */
  readonly rejectedOutOfScope: Estimate;
  /** Share of answerable questions the search answered. */
  readonly answeredAnswerable: Estimate;
  readonly latencyMs: { readonly p50: number; readonly p95: number };
}

export function measureRetrieval(questions: readonly LawQuestion[], retriever: Retriever): RetrievalReport {
  const times: number[] = [];
  const results = questions.map((q) => {
    const started = performance.now();
    const abstained = retriever.abstains(q.question);
    times.push(performance.now() - started);
    return { q, abstained, ranked: retriever.rank(q.question), gold: new Set(q.goldChunkIds) };
  });
  const answerable = results.filter((r) => r.q.answerable);
  const outOfScope = results.filter((r) => !r.q.answerable);
  const over = <T>(rows: readonly T[], value: (row: T) => number): Estimate => estimate(rows.map((row) => ({ value: value(row) })));
  return {
    answerable: answerable.length,
    outOfScope: outOfScope.length,
    recallAt1: over(answerable, (r) => hitAt(r.ranked, r.gold, 1)),
    recallAt5: over(answerable, (r) => hitAt(r.ranked, r.gold, 5)),
    mrr: over(answerable, (r) => reciprocalRank(r.ranked, r.gold)),
    ndcgAt5: over(answerable, (r) => ndcgAt(r.ranked, r.gold, 5)),
    rejectedOutOfScope: over(outOfScope, (r) => (r.abstained ? 1 : 0)),
    answeredAnswerable: over(answerable, (r) => (r.abstained ? 0 : 1)),
    latencyMs: { p50: percentile(times, 0.5), p95: percentile(times, 0.95) },
  };
}
