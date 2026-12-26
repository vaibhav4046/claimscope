"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Finding, Planner } from "@/lib/contracts";
import { sendFeedback } from "@/lib/feedback/client";

/**
 * Rate or correct one finding. The item goes to the review queue; nothing about the report or the
 * claim changes until a reviewer accepts it and it becomes an eval case.
 */

type State = { step: "idle" } | { step: "writing" } | { step: "sending" } | { step: "sent"; verdict: "right" | "wrong" } | { step: "failed"; reason: string };

interface Props {
  caseId: string;
  planner: Planner;
  finding: Finding;
  /** Id of the element that holds the statement, so each button says which finding it rates. */
  statementId: string;
}

export function FindingFeedback({ caseId, planner, finding, statementId }: Props) {
  const [state, setState] = useState<State>({ step: "idle" });
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();

  useEffect(() => {
    if (state.step === "writing") box.current?.focus();
  }, [state.step]);

  async function send(verdict: "right" | "wrong", text: string) {
    setState({ step: "sending" });
    const result = await sendFeedback({
      kind: "finding",
      caseId,
      planner,
      verdict,
      statement: finding.statement,
      evidenceIds: finding.evidenceIds,
      note: text,
    });
    setState(result.ok ? { step: "sent", verdict } : { step: "failed", reason: result.reason });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (note.trim() === "") {
      setNoteError(true);
      box.current?.focus();
      return;
    }
    void send("wrong", note.trim());
  }

  if (state.step === "sent") {
    return (
      <p role="status" className="mt-2 text-xs text-ink-3">
        {state.verdict === "right" ? "Marked right." : "Correction sent."} It is in the review queue.
      </p>
    );
  }

  const writing = state.step === "writing";
  return (
    <div className="no-print mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-quiet btn-small" aria-describedby={statementId} disabled={state.step === "sending"} onClick={() => void send("right", "")}>
          Mark right
        </button>
        <button type="button" className="btn btn-quiet btn-small" aria-describedby={statementId} aria-expanded={writing} disabled={state.step === "sending"} onClick={() => setState(writing ? { step: "idle" } : { step: "writing" })}>
          Mark wrong
        </button>
        {state.step === "failed" ? (
          <span role="alert" className="text-xs font-medium text-signal-ink">
            Not saved: {state.reason}.
          </span>
        ) : null}
      </div>
      {writing ? (
        <form noValidate onSubmit={submit} className="mt-2 max-w-xl">
          <label htmlFor={noteId} className="mb-1 block text-sm font-medium text-ink">
            What is wrong with this finding?
          </label>
          <textarea
            id={noteId}
            ref={box}
            rows={2}
            maxLength={500}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              setNoteError(false);
            }}
            aria-invalid={noteError}
            aria-describedby={noteError ? `${noteId}-error` : undefined}
            className="input resize-y"
          />
          {noteError ? (
            <p id={`${noteId}-error`} className="mt-1 text-xs font-medium text-signal-ink">
              Say what is wrong, so a reviewer can act on it.
            </p>
          ) : null}
          <button type="submit" className="btn btn-small mt-2">
            Send correction
          </button>
        </form>
      ) : null}
    </div>
  );
}
