import type { LawChunk, LawHit } from "@/lib/contracts";
import { loadLaw } from "./load";
import { searchData, type LawSearch } from "./search";

const DEFAULT_K = 5;

/** Top chunks for a query, best first. Empty when nothing scores above the abstain score. */
export function searchLaw(query: string, k: number = DEFAULT_K): LawHit[] {
  return searchLawDetailed(query, k).hits;
}

/** Like searchLaw, and also says whether it abstained and the best raw score. */
export function searchLawDetailed(query: string, k: number = DEFAULT_K): LawSearch {
  return searchData(loadLaw(), query, k);
}

export function getChunk(id: string): LawChunk | undefined {
  return loadLaw().byId.get(id);
}

export { loadLaw } from "./load";
export type { LawCorpus } from "./load";
export type { LawSearch } from "./search";
