"use client";

import { useEffect, useId, useRef, useState } from "react";
import { BandMeter, ConformalTag } from "@/components/ui/RiskMarks";
import { ErrorPanel, Skeleton } from "@/components/ui/States";
import { ApiError, scoreWithOverrides } from "@/lib/api-client";
import type { FeatureSpec, ScoreResult } from "@/lib/contracts";
import { plural, formatProbability } from "@/lib/format";
import { WhatIfInputs } from "./WhatIfInputs";
import { WhatIfResult } from "./WhatIfResult";
import { parseDrafts, type FeatureChange, type WhatIfBaseline } from "./whatIfLogic";

/**
 * Edits the model's input vector for one case and scores it again through /api/score. Only the
 * values that differ from the baseline are sent. The claim itself is never touched.
 */

type Outcome =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; result: ScoreResult; changes: FeatureChange[] };

/** One request at a time: a new re-score, a reset or leaving the page aborts the one in flight. */
function useRescore(caseId: string, features: Readonly<Record<string, number>>) {
  const [outcome, setOutcome] = useState<Outcome>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  async function rescore(overrides: Readonly<Record<string, number>>) {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setOutcome({ status: "loading" });
    try {
      const result = await scoreWithOverrides(caseId, overrides, current.signal);
      if (current.signal.aborted) return;
      const changes = Object.entries(overrides).map(([feature, to]) => ({ feature, from: features[feature], to }));
      setOutcome({ status: "done", result, changes });
    } catch (cause) {
      if (current.signal.aborted) return;
      const message = cause instanceof ApiError ? cause.userMessage : "The re-score could not be completed. Nothing was changed.";
      setOutcome({ status: "error", message });
    }
  }

  function clear() {
    controller.current?.abort();
    setOutcome({ status: "idle" });
  }

  return { outcome, rescore, clear };
}

function BaselineStrip({ baseline }: { baseline: WhatIfBaseline }) {
  return (
    <dl className="titleblock mt-4">
      <div>
        <dt className="label">Baseline probability</dt>
        <dd className="num mt-1 text-sm text-ink">{formatProbability(baseline.probability)}</dd>
      </div>
      <div>
        <dt className="label">Baseline band</dt>
        <dd className="mt-1">
          <BandMeter band={baseline.band} />
        </dd>
      </div>
      <div>
        <dt className="label">Baseline conformal label</dt>
        <dd className="mt-1">
          <ConformalTag label={baseline.conformal} />
        </dd>
      </div>
    </dl>
  );
}

function LoadingResult() {
  return (
    <div>
      <p className="sr-only">Re-scoring with your values.</p>
      <Skeleton className="h-6 w-80 max-w-full" />
      <Skeleton className="mt-4 h-24 w-full" />
    </div>
  );
}

function hintFor(changedCount: number, invalidCount: number): string {
  if (invalidCount > 0) return "Fix the highlighted values first.";
  if (changedCount === 0) return "Nothing changed yet. Edit a value above.";
  return `${plural(changedCount, "value")} changed. Only these are sent.`;
}

interface ActionRowProps {
  hintId: string;
  hint: string;
  rescoreDisabled: boolean;
  resetDisabled: boolean;
  onRescore: () => void;
  onReset: () => void;
}

function ActionRow({ hintId, hint, rescoreDisabled, resetDisabled, onRescore, onReset }: ActionRowProps) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <button type="button" className="btn btn-primary" disabled={rescoreDisabled} aria-describedby={hintId} onClick={onRescore}>
        Re-score with these values
      </button>
      <button type="button" className="btn btn-quiet" disabled={resetDisabled} onClick={onReset}>
        Reset
      </button>
      <span id={hintId} className="text-sm text-ink-3">
        {hint}
      </span>
    </div>
  );
}

interface WhatIfPanelProps {
  caseId: string;
  features: Record<string, number>;
  specs?: readonly FeatureSpec[];
  baseline: WhatIfBaseline;
}

export function WhatIfPanel({ caseId, features, specs, baseline }: WhatIfPanelProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const { outcome, rescore, clear } = useRescore(caseId, features);
  const hintId = useId();
  const { overrides, invalid } = parseDrafts(features, drafts);
  const changedCount = Object.keys(overrides).length;
  const loading = outcome.status === "loading";

  return (
    <div className="@container">
      <p className="max-w-[66ch] text-sm text-ink-2">
        <strong className="font-semibold text-ink">This edits the model&apos;s input vector. It does not change the claim.</strong> Change a
        value, score again, and see how the probability, band and contributions move. The same model that scored the case scores the
        edited vector.
      </p>
      <BaselineStrip baseline={baseline} />
      <WhatIfInputs
        features={features}
        specs={specs}
        contributions={baseline.contributions}
        drafts={drafts}
        overrides={overrides}
        invalid={invalid}
        onEdit={(name, text) => setDrafts((previous) => ({ ...previous, [name]: text }))}
      />
      <ActionRow
        hintId={hintId}
        hint={hintFor(changedCount, invalid.length)}
        rescoreDisabled={loading || invalid.length > 0 || changedCount === 0}
        resetDisabled={Object.keys(drafts).length === 0 && outcome.status === "idle"}
        onRescore={() => void rescore(overrides)}
        onReset={() => {
          setDrafts({});
          clear();
        }}
      />
      {outcome.status === "error" ? (
        <div className="mt-6">
          <ErrorPanel title="The re-score did not run">{outcome.message}</ErrorPanel>
        </div>
      ) : null}
      <div aria-live="polite" className="mt-8 empty:mt-0">
        {loading ? <LoadingResult /> : null}
        {outcome.status === "done" ? <WhatIfResult baseline={baseline} result={outcome.result} changes={outcome.changes} /> : null}
      </div>
    </div>
  );
}
