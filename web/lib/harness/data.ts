/**
 * The read-only data the tools need, behind an interface so tests can inject small in-memory
 * books and the real runtime can read the cached artifacts.
 */
import type { CaseFile, LawChunk, Ring, Stats19Summary } from "../contracts";
import { getCase, getCases, getLawChunks, getRing, getStats19 } from "../data";

export interface HarnessData {
  readonly cases: readonly CaseFile[];
  getCase(id: string): CaseFile | undefined;
  getRing(id: string): Ring | undefined;
  stats19(): Stats19Summary;
  /** A statute chunk by id, used to check that a cited provision exists in the corpus. */
  lawChunk(id: string): LawChunk | undefined;
  /**
   * What is done to claim text before similar_claims tokenises it. Absent means the injection
   * guard (removeInjected). Only the evals set it, to measure a run with the guard switched off.
   */
  readonly guardText?: (text: string) => string;
}

export interface MemoryParts {
  cases: readonly CaseFile[];
  rings: readonly Ring[];
  stats19: Stats19Summary;
  lawChunks: readonly LawChunk[];
}

export function memoryData(parts: MemoryParts): HarnessData {
  const cases = new Map(parts.cases.map((c) => [c.id, c]));
  const rings = new Map(parts.rings.map((r) => [r.id, r]));
  const chunks = new Map(parts.lawChunks.map((c) => [c.id, c]));
  return {
    cases: parts.cases,
    getCase: (id) => cases.get(id),
    getRing: (id) => rings.get(id),
    stats19: () => parts.stats19,
    lawChunk: (id) => chunks.get(id),
  };
}

/** Artifacts read lazily from the data directory. Case and ring lookups use the loaders' id indexes. */
export function diskData(): HarnessData {
  let chunks: Map<string, LawChunk> | undefined;
  return {
    get cases() {
      return getCases();
    },
    getCase,
    getRing,
    stats19: getStats19,
    lawChunk(id) {
      chunks ??= new Map(getLawChunks().map((c) => [c.id, c]));
      return chunks.get(id);
    },
  };
}
