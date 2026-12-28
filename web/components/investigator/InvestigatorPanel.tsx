"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { EmptyState, ErrorPanel, Skeleton } from "@/components/ui/States";
import type { Planner } from "@/lib/contracts";
import { plural } from "@/lib/format";
import { ApprovalBar } from "./ApprovalBar";
import { PlannerChoice } from "./PlannerChoice";
import { ReportView } from "./ReportView";
import { PLANNER_LABELS } from "./reportCopy";
import { TraceTimeline } from "./TraceTimeline";
import { announcements, statusLine } from "./traceCopy";
import { countToolCalls, plannerFellBack, type TraceState } from "./traceState";
import { useInvestigation } from "./useInvestigation";

/**
 * Case-file investigator: pick a planner, run the harness, watch the trace stream in, read the
 * grounded report, record a human decision. Every state (idle, running, cancelled, failed, done)
 * is drawn. The panel assumes it sits under a level-2 heading supplied by the page.
 */

/** Spoken log for assistive technology: one line per step, appended as the run goes. */
function LiveLog({ lines }: { lines: readonly string[] }) {
  return (
    <div className="sr-only" aria-live="polite" aria-relevant="additions text">
      {lines.map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  );
}

function FallbackNotice({ state }: { state: TraceState }) {
  if (!plannerFellBack(state) || !state.plannerUsed) return null;
  const asked = PLANNER_LABELS[state.plannerRequested];
  const ran = PLANNER_LABELS[state.plannerUsed];
  return (
    <div className="mt-4 flex gap-3 border border-rule-strong bg-paper-2 px-4 py-3 text-sm text-ink">
      <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
      <p>
        <strong className="font-semibold">
          You chose the {asked} planner, but the {ran} planner ran.
        </strong>{" "}
        {state.plannerRequested === "llm"
          ? "The LLM planner falls back to the playbook on any error, so the trace below is the playbook's."
          : "The trace below is the one that ran."}
      </p>
    </div>
  );
}

function Notices({ state }: { state: TraceState }) {
  return (
    <>
      <FallbackNotice state={state} />
      {state.status === "failed" && state.error ? (
        <div className="mt-4">
          <ErrorPanel title="The investigation stopped before it finished">
            {state.error} Nothing was paid, declined or referred. The steps that ran are kept below.
          </ErrorPanel>
        </div>
      ) : null}
      {state.status === "cancelled" ? (
        <p className="mt-4 border border-dashed border-rule-strong px-4 py-3 text-sm text-ink-2">
          You stopped this run after {plural(countToolCalls(state.rows), "tool call")}. No report was filed. The steps that ran are kept
          below; run again to start over.
        </p>
      ) : null}
    </>
  );
}

function ReportPlaceholder() {
  return (
    <div className="border border-dashed border-rule-strong p-5">
      <p className="font-serif text-lg text-ink">The report is filed when the run ends.</p>
      <p className="mt-1 max-w-[62ch] text-sm text-ink-2">
        It lists each finding with the evidence behind it, the statutes cited, next steps, and what could not be established.
      </p>
      <div className="mt-4 space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

function ReportColumn({ caseId, state }: { caseId: string; state: TraceState }) {
  if (state.report) {
    return (
      <>
        <ReportView report={state.report} />
        <ApprovalBar caseId={caseId} planner={state.report.planner} recommendation={state.report.recommendation} />
      </>
    );
  }
  if (state.status === "running") return <ReportPlaceholder />;
  return (
    <EmptyState title="No report was filed.">
      A report exists only when a run finishes. Run the investigation again to get one.
    </EmptyState>
  );
}

function RunBody({ caseId, state }: { caseId: string; state: TraceState }) {
  if (state.status === "idle") {
    return (
      <div className="mt-6">
        <EmptyState title="No investigation has run for this case yet.">
          Choose a planner and run it. The harness reads the case, scores it, runs the fraud scenarios and screens the payee, then checks
          its own recommendation against the evidence it gathered. Each step shows here as it happens. It recommends; a person decides.
        </EmptyState>
      </div>
    );
  }
  const running = state.status === "running";
  return (
    <div className="mt-8 grid gap-x-10 gap-y-10 @3xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section aria-labelledby="trace-title" aria-busy={running} className="min-w-0">
        <h3 id="trace-title" className="font-serif text-lg font-medium text-ink">
          Trace
        </h3>
        <p className="mt-0.5 text-sm text-ink-3">Each step appears as the harness takes it.</p>
        <div className="mt-4">
          <TraceTimeline rows={state.rows} report={state.report} running={running} />
        </div>
      </section>
      <div id="investigation-report" tabIndex={-1} className="min-w-0">
        <ReportColumn caseId={caseId} state={state} />
      </div>
    </div>
  );
}

export function InvestigatorPanel({ caseId, llmReady }: { caseId: string; llmReady: boolean }) {
  const [planner, setPlanner] = useState<Planner>("playbook");
  const { state, run, cancel } = useInvestigation(caseId);
  const running = state.status === "running";
  const runButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(false);

  // Keep keyboard focus on a live control as the Run and Cancel buttons trade places.
  useEffect(() => {
    if (running) cancelButton.current?.focus();
    else if (wasRunning.current && document.activeElement === document.body) runButton.current?.focus();
    wasRunning.current = running;
  }, [running]);

  return (
    <div className="@container">
      <PlannerChoice value={planner} onChange={setPlanner} disabled={running} llmReady={llmReady} />
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button ref={runButton} type="button" className="btn btn-primary" disabled={running} onClick={() => void run(planner)}>
          <Icon name="play" size={14} />
          Run investigation
        </button>
        {running ? (
          <button ref={cancelButton} type="button" className="btn btn-quiet" onClick={cancel}>
            Cancel run
          </button>
        ) : null}
        <p className="text-sm text-ink-2">{statusLine(state)}</p>
      </div>
      {state.status === "idle" ? null : (
        <p className="mt-1.5 text-xs text-ink-3">Running again clears the previous trace and report.</p>
      )}
      <LiveLog lines={announcements(state)} />
      <Notices state={state} />
      <RunBody caseId={caseId} state={state} />
    </div>
  );
}
