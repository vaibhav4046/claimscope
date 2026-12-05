"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, screenName } from "@/lib/api-client";
import type { ScreenRequest, ScreenResult } from "@/lib/contracts";

export type ScreenPhase =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; request: ScreenRequest; result: ScreenResult }
  | { status: "failed"; request: ScreenRequest; message: string };

const IDLE: ScreenPhase = { status: "idle" };

/**
 * Runs one screening at a time. A new request cancels the one in flight, so a slow answer to an
 * earlier name can never overwrite the answer to the name on screen.
 */
export function useScreenRun() {
  const [phase, setPhase] = useState<ScreenPhase>(IDLE);
  const inFlight = useRef<AbortController | null>(null);

  const cancel = useCallback(() => inFlight.current?.abort(), []);
  useEffect(() => cancel, [cancel]);

  const run = useCallback(async (request: ScreenRequest) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setPhase({ status: "loading" });
    try {
      const result = await screenName(request, controller.signal);
      if (!controller.signal.aborted) setPhase({ status: "done", request, result });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof ApiError ? error.userMessage : "Something went wrong. Nothing was changed.";
      setPhase({ status: "failed", request, message });
    }
  }, []);

  const reset = useCallback(() => {
    cancel();
    setPhase(IDLE);
  }, [cancel]);

  return { phase, run, reset };
}
