/**
 * similar_claims (labelled train-split precedents) and search_law (statute retrieval).
 */
import { z } from "zod";
import { ClaimType, Typology, Unit } from "../../contracts";
import { NEAR_DUPLICATE_SIMILARITY } from "../constants";
import { precedentsFor } from "../precedent";
import { fmtNum } from "../numfmt";
import { defineTool } from "./types";

const DEFAULT_K = 5;
const MAX_K = 10;

export const SimilarInput = z.object({ k: z.number().int().min(1).max(MAX_K).optional() });

export const SimilarOutput = z.object({
  /** Number of train-split cases in the precedent library. Held-out labels are never searched. */
  librarySize: z.number().int(),
  k: z.number().int(),
  returned: z.number().int(),
  fraudCount: z.number().int(),
  /** Neighbours at or above the near-duplicate similarity. */
  nearDuplicates: z.number().int(),
  fraudNearDuplicates: z.number().int(),
  maxSimilarity: Unit,
  neighbours: z.array(
    z.object({
      caseId: z.string(),
      similarity: Unit,
      isFraud: z.boolean(),
      typology: Typology.nullable(),
      claimType: ClaimType,
      ringId: z.string().nullable(),
    }),
  ),
});
export type SimilarOutput = z.infer<typeof SimilarOutput>;

export const similarClaimsTool = defineTool({
  name: "similar_claims",
  description: "Find the most similar past claims by narrative (train split only) and report how they were labelled.",
  input: SimilarInput,
  output: SimilarOutput,
  run({ k = DEFAULT_K }, { caseFile: c, data }): SimilarOutput {
    const library = precedentsFor(data);
    const neighbours = library.search(c.narrative, k, c.id);
    const near = neighbours.filter((n) => n.similarity >= NEAR_DUPLICATE_SIMILARITY);
    return {
      librarySize: library.size,
      k,
      returned: neighbours.length,
      fraudCount: neighbours.filter((n) => n.isFraud).length,
      nearDuplicates: near.length,
      fraudNearDuplicates: near.filter((n) => n.isFraud).length,
      maxSimilarity: neighbours[0]?.similarity ?? 0,
      neighbours,
    };
  },
  summarise: (o) =>
    o.returned === 0
      ? "no similar precedents"
      : `${o.fraudCount} of ${o.returned} nearest precedents were fraud, closest similarity ${fmtNum(o.maxSimilarity)}, ${o.nearDuplicates} near duplicate(s)`,
});

const MAX_HITS = 5;
const HITS_PER_QUERY = 3;

export const SearchLawInput = z.object({ queries: z.array(z.string().min(3).max(200)).min(1).max(2) });

export const SearchLawOutput = z.object({
  queries: z.array(z.string()),
  abstained: z.boolean(),
  hits: z.array(
    z.object({
      chunkId: z.string(),
      citation: z.string(),
      heading: z.string(),
      url: z.url(),
      score: z.number(),
      snippet: z.string(),
      matchedTerms: z.array(z.string()),
      query: z.string(),
    }),
  ),
});
export type SearchLawOutput = z.infer<typeof SearchLawOutput>;

export const searchLawTool = defineTool({
  name: "search_law",
  description: "Search UK statutes for provisions relevant to the fired scenarios. One or two short queries.",
  input: SearchLawInput,
  output: SearchLawOutput,
  run({ queries }, { deps }): SearchLawOutput {
    const best = new Map<string, SearchLawOutput["hits"][number]>();
    for (const query of queries) {
      for (const hit of deps.searchLaw(query, HITS_PER_QUERY)) {
        const known = best.get(hit.chunkId);
        if (known === undefined || hit.score > known.score) best.set(hit.chunkId, { ...hit, query });
      }
    }
    const hits = [...best.values()].sort((a, b) => b.score - a.score).slice(0, MAX_HITS);
    return { queries, abstained: hits.length === 0, hits };
  },
  summarise: (o) =>
    o.abstained ? "no confident statute match in the corpus" : `${o.hits.length} provision(s): ${o.hits.map((h) => h.citation).join("; ")}`,
});
