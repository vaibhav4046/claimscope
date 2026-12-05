import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { LawChunk, LawIndex, LawMetrics } from "@/lib/contracts";
import type { LawData } from "./search";

export interface LawCorpus extends LawData {
  readonly metrics: LawMetrics;
  readonly byId: ReadonlyMap<string, LawChunk>;
}

const DEFAULT_DIR = join(process.cwd(), "data");
const loaded = new Map<string, LawCorpus>();

function readJson<T>(dir: string, name: string, schema: z.ZodType<T>): T {
  const path = join(dir, name);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (cause) {
    throw new Error(`cannot read ${path}`, { cause });
  }
  const result = schema.safeParse(raw);
  if (!result.success) throw new Error(`${name} failed validation:\n${z.prettifyError(result.error)}`);
  return result.data;
}

/**
 * Read and validate the statute corpus once per process. Failing loudly is deliberate: a legal
 * lookup that silently runs on a truncated corpus would report "nothing found" for real law.
 */
export function loadLaw(dir: string = DEFAULT_DIR): LawCorpus {
  const cached = loaded.get(dir);
  if (cached) return cached;
  const chunks = readJson(dir, "law_chunks.json", z.array(LawChunk));
  const index = readJson(dir, "law_index.json", LawIndex);
  const metrics = readJson(dir, "metrics_law.json", LawMetrics);
  if (index.docCount !== chunks.length || index.docLengths.length !== chunks.length) {
    throw new Error(
      `law index covers ${index.docCount} chunks (${index.docLengths.length} lengths) but there are ${chunks.length}`,
    );
  }
  const corpus: LawCorpus = {
    chunks,
    index,
    abstainScore: metrics.abstainScore,
    metrics,
    byId: new Map(chunks.map((chunk) => [chunk.id, chunk])),
  };
  loaded.set(dir, corpus);
  return corpus;
}
