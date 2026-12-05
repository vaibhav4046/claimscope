"use client";

import { type ReactNode, useState } from "react";
import { DEFAULT_RESULT_COUNT, addressWithQuery, type ResultCount } from "./law-input";
import { LawForm } from "./LawForm";
import { LawResults } from "./LawResults";
import type { ActCoverage } from "./NoHits";
import { useLawSearch } from "./useLawSearch";

interface LawSearchProps {
  /** The ?q= value read on the server, so a shared link runs its search on arrival. */
  initialQuery: string;
  abstainScore: number;
  /** Benchmark recall at 5 from metrics_law.json, quoted when a search finds nothing. */
  recallAt5: number;
  acts: readonly ActCoverage[];
  /** Retrieval-quality note and how the search works, rendered on the server and set in the margin. */
  explainer: ReactNode;
}

/** Search box and results on the left, how the search works and how well it ranks in the margin. */
export function LawSearch({ initialQuery, abstainScore, recallAt5, acts, explainer }: LawSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [count, setCount] = useState<ResultCount>(DEFAULT_RESULT_COUNT);
  const { phase, search } = useLawSearch(initialQuery);

  function runSearch(text: string, size: ResultCount) {
    // replaceState, not push: each search is not a page, and Back should leave the sheet.
    window.history.replaceState(null, "", addressWithQuery(window.location.href, text));
    search(text, size);
  }

  return (
    <div className="grid gap-x-12 gap-y-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="min-w-0">
        <LawForm
          query={query}
          count={count}
          startsTouched={initialQuery !== ""}
          onQueryChange={setQuery}
          onCountChange={setCount}
          onSearch={runSearch}
        />
        <LawResults phase={phase} abstainScore={abstainScore} recallAt5={recallAt5} acts={acts} onRetry={runSearch} />
      </div>
      <aside aria-label="How the search works" className="min-w-0 space-y-10">
        {explainer}
      </aside>
    </div>
  );
}
