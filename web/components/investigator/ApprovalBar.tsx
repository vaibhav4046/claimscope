"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { RECOMMENDATIONS, type Planner, type Recommendation } from "@/lib/contracts";
import { sendFeedback, type SendResult } from "@/lib/feedback/client";
import { formatDateTime } from "@/lib/format";
import { checkOverride, describeDecision, type Decision } from "./decision";
import { OUTCOME_LABELS, RECOMMENDATION_LABELS } from "./reportCopy";

/**
 * The human step. The choice is sent to the review queue when the server keeps one, so a reviewer
 * can turn it into an eval case. Nothing is paid, declined or referred either way, and the copy
 * says so before and after the choice.
 */

interface ControlProps<T> {
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  controlRef: RefObject<T | null>;
}

function OutcomeSelect({ value, onChange, error, controlRef }: ControlProps<HTMLSelectElement>) {
  return (
    <Field label="Outcome" error={error}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          ref={controlRef}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className="input"
        >
          <option value="">Choose an outcome</option>
          {RECOMMENDATIONS.map((code) => (
            <option key={code} value={code}>
              {OUTCOME_LABELS[code]}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function ReasonBox({ value, onChange, error, controlRef }: ControlProps<HTMLTextAreaElement>) {
  return (
    <Field label="Reason" hint="Required. Say what you know that the report does not." error={error}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          ref={controlRef}
          required
          rows={3}
          maxLength={500}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className="input resize-y"
        />
      )}
    </Field>
  );
}

function OverrideForm({ onRecord, onCancel }: { onRecord: (outcome: Recommendation, reason: string) => void; onCancel: () => void }) {
  const [outcome, setOutcome] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ outcome: string | null; reason: string | null } | null>(null);
  const outcomeRef = useRef<HTMLSelectElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => outcomeRef.current?.focus(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = checkOverride(outcome, reason);
    if (check.ok) return onRecord(check.outcome, check.reason);
    setErrors(check.errors);
    (check.errors.outcome ? outcomeRef : reasonRef).current?.focus();
  }

  return (
    <form id="override-form" noValidate onSubmit={submit} className="mt-5 grid max-w-xl gap-4 border border-rule-strong bg-raised p-4">
      <OutcomeSelect value={outcome} onChange={setOutcome} error={errors?.outcome ?? null} controlRef={outcomeRef} />
      <ReasonBox value={reason} onChange={setReason} error={errors?.reason ?? null} controlRef={reasonRef} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn btn-primary">
          Record override
        </button>
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface RecordedProps {
  decision: Decision;
  recommended: Recommendation;
  /** Undefined while the request is in flight. */
  sent: SendResult | undefined;
  onChange: () => void;
}

function Recorded({ decision, recommended, sent, onChange }: RecordedProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section ref={ref} tabIndex={-1} aria-labelledby="decision-title" className="mt-10 border-t border-ink pt-4">
      <div className="border-2 border-dashed border-ink bg-paper-2 p-4">
        <p role="status" className="tag border-dashed text-ink">
          <Icon name="shield" size={12} />
          {sent === undefined ? "Saving to the review queue" : sent.ok ? `Saved to the review queue as ${sent.id}` : "Recorded here only, not sent anywhere"}
        </p>
        <h3 id="decision-title" className="mt-2 font-serif text-lg font-medium text-ink">
          {describeDecision(decision, recommended)}
        </h3>
        {decision.kind === "overridden" ? <p className="doc-text mt-2 text-base">Your reason: {decision.reason}</p> : null}
        <p className="mt-3 max-w-[66ch] text-sm font-medium text-ink">
          {sent?.ok
            ? "A reviewer can turn this into an eval case. ClaimScope has not paid, declined or referred anything."
            : "Recorded in this browser only. ClaimScope has not paid, declined or referred anything. Reload the page and this record is gone."}
        </p>
        {sent && !sent.ok ? <p className="mt-1 text-xs text-ink-3">Not saved to the queue: {sent.reason}.</p> : null}
        <p className="num mt-2 text-xs text-ink-3">{formatDateTime(decision.at)}</p>
        <button type="button" className="btn btn-quiet mt-3" onClick={onChange}>
          Change decision
        </button>
      </div>
    </section>
  );
}

interface ChoiceButtonsProps {
  recommendation: Recommendation;
  overriding: boolean;
  firstChoice: RefObject<HTMLButtonElement | null>;
  onDecide: (decision: Decision) => void;
  onToggleOverride: () => void;
}

function ChoiceButtons({ recommendation, overriding, firstChoice, onDecide, onToggleOverride }: ChoiceButtonsProps) {
  const at = () => new Date().toISOString();
  return (
    <div className="mt-4 flex flex-wrap gap-3">
      <button
        ref={firstChoice}
        type="button"
        className="btn btn-primary"
        onClick={() => onDecide({ kind: "approved", outcome: recommendation, at: at() })}
      >
        <Icon name="check" size={16} />
        Approve recommendation
      </button>
      <button type="button" className="btn" onClick={() => onDecide({ kind: "info_requested", outcome: "request_info", at: at() })}>
        Request more information
      </button>
      <button type="button" className="btn btn-quiet" aria-expanded={overriding} aria-controls="override-form" onClick={onToggleOverride}>
        Override with my own decision
      </button>
    </div>
  );
}

export function ApprovalBar({ caseId, planner, recommendation }: { caseId: string; planner: Planner; recommendation: Recommendation }) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [sent, setSent] = useState<SendResult>();
  const [overriding, setOverriding] = useState(false);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const hadDecision = useRef(false);
  const latestSend = useRef(0);

  function record(next: Decision) {
    setSent(undefined);
    setDecision(next);
    const sequence = ++latestSend.current;
    const note = next.kind === "overridden" ? next.reason : "";
    void sendFeedback({ kind: "decision", caseId, planner, recommended: recommendation, outcome: next.outcome, note }).then((result) => {
      // A slow reply for an earlier choice must not describe the current one.
      if (latestSend.current === sequence) setSent(result);
    });
  }

  // Changing a decision brings the choices back; put focus on the first of them.
  useEffect(() => {
    if (hadDecision.current && decision === null) firstChoice.current?.focus();
    hadDecision.current = decision !== null;
  }, [decision]);

  if (decision) return <Recorded decision={decision} recommended={recommendation} sent={sent} onChange={() => setDecision(null)} />;

  return (
    <section aria-labelledby="approval-title" className="mt-10 border-t border-ink pt-4">
      <h3 id="approval-title" className="font-serif text-lg font-medium text-ink">
        Your decision
      </h3>
      <p className="mt-1 max-w-[66ch] text-sm text-ink-2">
        ClaimScope recommends and a person decides. Your choice is saved to the review queue when this server keeps one. Nothing is
        paid, declined or referred.
      </p>
      <p className="mt-3 text-sm text-ink">
        Recommendation on file: <strong className="font-semibold">{RECOMMENDATION_LABELS[recommendation]}</strong>
      </p>
      <ChoiceButtons
        recommendation={recommendation}
        overriding={overriding}
        firstChoice={firstChoice}
        onDecide={record}
        onToggleOverride={() => setOverriding((open) => !open)}
      />
      {overriding ? (
        <OverrideForm
          onCancel={() => setOverriding(false)}
          onRecord={(outcome, reason) => {
            record({ kind: "overridden", outcome, reason, at: new Date().toISOString() });
            setOverriding(false);
          }}
        />
      ) : null}
    </section>
  );
}
