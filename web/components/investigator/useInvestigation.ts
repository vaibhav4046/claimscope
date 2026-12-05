"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { ApiError, streamInvestigation } from "@/lib/api-client";
import type { Planner } from "@/lib/contracts";
import { initialTraceState, traceReducer, type TraceState } from "./traceState";

const DEFAULT_PLANNER: Planner = "playbook";
const UNEXPECTED = "The investigation stopped unexpectedly. Nothing was changed.";

/**
 * Owns one streamed run at a time. Starting a run aborts the previous one, and leaving the page
 * aborts the stream, so a late event can never land in a trace the person has already replaced.
 */
export function useInvestigation(caseId: string): {
  state: TraceState;
  run: (planner: Planner) => Promise<void>;
  cancel: () => void;
} {
  const [state, dispatch] = useReducer(traceReducer, DEFAULT_PLANNER, initialTraceState);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(
    async (planner: Planner) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      dispatch({ type: "begin", plannerRequested: planner });
      try {
        await streamInvestigation(
          { caseId, planner },
          (event) => {
            if (!current.signal.aborted) dispatch(event);
          },
          current.signal,
        );
        if (!current.signal.aborted) dispatch({ type: "stream_closed" });
      } catch (cause) {
        if (current.signal.aborted) return;
        dispatch({ type: "failed", message: cause instanceof ApiError ? cause.userMessage : UNEXPECTED });
      }
    },
    [caseId],
  );

  const cancel = useCallback(() => {
    controller.current?.abort();
    dispatch({ type: "cancelled" });
  }, []);

  return { state, run, cancel };
}
