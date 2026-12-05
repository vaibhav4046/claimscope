"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, searchLaw } from "@/lib/api-client";
import type { LawHit } from "@/lib/contracts";
import { DEFAULT_RESULT_COUNT, type ResultCount, validateLawQuery } from "./law-input";

export type LawPhase =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; query: string; hits: readonly LawHit[] }
  | { status: "failed"; query: string; count: ResultCount; message: string };

/**
 * Searches on demand and once on mount when the address carried a query (?q=). A new search
 * cancels the one in flight, and leaving the page cancels both, so a late answer never lands on
 * a sheet the person has already left or replaced.
 */
export function useLawSearch(initialQuery: string) {
  const [phase, setPhase] = useState<LawPhase>(() =>
    validateLawQuery(initialQuery).ok ? { status: "loading" } : { status: "idle" },
  );
  const inFlight = useRef<AbortController | null>(null);

  const cancel = useCallback(() => inFlight.current?.abort(), []);
  useEffect(() => cancel, [cancel]);

  // Promise callbacks, not await: the state updates then run later, never inside the calling effect.
  const fetchHits = useCallback((query: string, count: ResultCount, controller: AbortController) => {
    searchLaw(query, count, controller.signal)
      .then((hits) => {
        if (!controller.signal.aborted) setPhase({ status: "done", query, hits });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof ApiError ? error.userMessage : "Something went wrong. Nothing was changed.";
        setPhase({ status: "failed", query, count, message });
      });
  }, []);

  const search = useCallback(
    (query: string, count: ResultCount) => {
      cancel();
      const controller = new AbortController();
      inFlight.current = controller;
      setPhase({ status: "loading" });
      fetchHits(query, count, controller);
    },
    [cancel, fetchHits],
  );

  // The first search starts here without a synchronous state change: the initial phase is already "loading".
  useEffect(() => {
    const check = validateLawQuery(initialQuery);
    if (!check.ok) return;
    const controller = new AbortController();
    inFlight.current = controller;
    fetchHits(check.query, DEFAULT_RESULT_COUNT, controller);
    return () => controller.abort();
  }, [initialQuery, fetchHits]);

  return { phase, search };
}
