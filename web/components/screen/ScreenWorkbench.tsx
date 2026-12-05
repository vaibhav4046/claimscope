"use client";

import { type ReactNode, useState } from "react";
import { ResultsRegion } from "./ScreenResults";
import { ScreenForm } from "./ScreenForm";
import { EMPTY_SCREEN_FORM, validateScreenForm } from "./screen-input";
import { type Suggestion, Suggestions } from "./Suggestions";
import { useScreenRun } from "./useScreenRun";

interface ScreenWorkbenchProps {
  suggestions: readonly Suggestion[];
  /** Thresholds, benchmark and the honest note, rendered on the server and set in the margin. */
  explainer: ReactNode;
}

/** Form and results on the left, the explanation of what the numbers mean in the margin. */
export function ScreenWorkbench({ suggestions, explainer }: ScreenWorkbenchProps) {
  const [values, setValues] = useState(EMPTY_SCREEN_FORM);
  const { phase, run, reset } = useScreenRun();

  function pick(item: Suggestion) {
    const next = { ...EMPTY_SCREEN_FORM, name: item.name, type: item.type ?? "" };
    setValues(next);
    const check = validateScreenForm(next);
    if (check.ok) void run(check.request);
  }

  function clear() {
    setValues(EMPTY_SCREEN_FORM);
    reset();
  }

  return (
    <div className="grid gap-x-12 gap-y-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="min-w-0">
        <ScreenForm values={values} onChange={setValues} onSubmit={run} onReset={clear} />
        <Suggestions items={suggestions} onPick={pick} />
        <ResultsRegion phase={phase} onRetry={run} />
      </div>
      <aside aria-label="How screening works" className="min-w-0 space-y-10">
        {explainer}
      </aside>
    </div>
  );
}
