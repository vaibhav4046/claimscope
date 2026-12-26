"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { OUTCOME_LABELS } from "@/components/investigator/reportCopy";
import { EmptyState, ErrorPanel, Skeleton } from "@/components/ui/States";
import type { Feedback } from "@/lib/contracts/feedback";
import { formatDateTime, plural } from "@/lib/format";

/** The reviewer's side of the queue: read what investigators sent, accept or reject each item. */

type View =
  | { step: "loading" }
  | { step: "token"; wrong: boolean }
  | { step: "off"; reason: string }
  | { step: "ready"; items: Feedback[] };

const STATUS_LABEL: Record<Feedback["status"], string> = { pending: "Waiting", accepted: "Accepted", rejected: "Rejected" };

const headers = (token: string): HeadersInit => (token ? { authorization: `Bearer ${token}` } : {});

function Summary({ item }: { item: Feedback }) {
  if (item.kind === "finding") {
    return (
      <>
        <p className="text-sm font-medium text-ink">Finding marked {item.verdict}</p>
        <p className="doc-text mt-1 text-base">{item.statement}</p>
      </>
    );
  }
  const agreed = item.recommended === item.outcome;
  return (
    <p className="text-sm font-medium text-ink">
      {agreed ? "Recommendation approved: " : `Recommended ${OUTCOME_LABELS[item.recommended].toLowerCase()}, investigator chose: `}
      {OUTCOME_LABELS[item.outcome].toLowerCase()}
    </p>
  );
}

function Item({ item, onDecide }: { item: Feedback; onDecide: (id: string, status: "accepted" | "rejected") => void }) {
  return (
    <li className="grid gap-x-8 gap-y-3 py-4 md:grid-cols-[14rem_minmax(0,1fr)_auto]">
      <div>
        <Link href={`/case/${item.caseId}`} className="num font-medium">
          {item.caseId}
        </Link>
        <p className="num mt-0.5 text-xs text-ink-3">{formatDateTime(item.createdAt)}</p>
        <p className="tag mt-1.5">{STATUS_LABEL[item.status]}</p>
      </div>
      <div className="min-w-0">
        <Summary item={item} />
        {item.note ? <p className="mt-1.5 break-words text-sm text-ink-2">Note: {item.note}</p> : null}
      </div>
      <div className="flex flex-wrap content-start gap-2">
        <button type="button" className="btn btn-small" disabled={item.status === "accepted"} aria-label={`Accept ${item.id} on ${item.caseId}`} onClick={() => onDecide(item.id, "accepted")}>
          Accept
        </button>
        <button type="button" className="btn btn-quiet btn-small" disabled={item.status === "rejected"} aria-label={`Reject ${item.id} on ${item.caseId}`} onClick={() => onDecide(item.id, "rejected")}>
          Reject
        </button>
      </div>
    </li>
  );
}

function TokenForm({ wrong, onToken }: { wrong: boolean; onToken: (token: string) => void }) {
  const [value, setValue] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onToken(value.trim());
  }
  return (
    <form onSubmit={submit} className="max-w-md">
      <label htmlFor="review-token" className="mb-1 block text-sm font-medium text-ink">
        Reviewer token
      </label>
      <input id="review-token" type="password" autoComplete="off" required value={value} onChange={(event) => setValue(event.target.value)} className="input" />
      <p className="mt-1 text-xs text-ink-3">The value of CLAIMSCOPE_REVIEW_TOKEN on this server. It stays in this tab.</p>
      {wrong ? (
        <p role="alert" className="mt-1 text-xs font-medium text-signal-ink">
          That token was not accepted.
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary mt-3">
        Open the queue
      </button>
    </form>
  );
}

/** What the page should show for this token. It never throws. */
function readQueue(token: string): Promise<View> {
  return fetch("/api/feedback", { headers: headers(token), cache: "no-store" })
    .then(async (response): Promise<View> => {
      const body = (await response.json()) as { items?: Feedback[]; error?: string };
      if (response.ok && body.items) return { step: "ready", items: body.items };
      if (response.status === 401) return { step: "token", wrong: token !== "" };
      return { step: "off", reason: body.error ?? `the server answered ${response.status}` };
    })
    .catch((): View => ({ step: "off", reason: "the server could not be reached" }));
}

export function ReviewQueue() {
  const [token, setToken] = useState("");
  const [view, setView] = useState<View>({ step: "loading" });
  const [problem, setProblem] = useState("");

  // Promise callbacks, not await: the state update then runs later, never inside the calling effect.
  const load = useCallback((using: string) => readQueue(using).then(setView), []);

  useEffect(() => {
    void load("");
  }, [load]);

  async function decide(id: string, status: "accepted" | "rejected") {
    setProblem("");
    const response = await fetch("/api/feedback/decide", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers(token) },
      body: JSON.stringify({ id, status }),
    }).catch(() => undefined);
    if (!response?.ok) setProblem(`The verdict on ${id} was not saved. Try again.`);
    await load(token);
  }

  if (view.step === "loading") {
    return (
      <div role="status" aria-label="Loading the review queue" className="space-y-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (view.step === "token") {
    return (
      <TokenForm
        wrong={view.wrong}
        onToken={(value) => {
          setToken(value);
          void load(value);
        }}
      />
    );
  }
  if (view.step === "off") {
    return (
      <ErrorPanel title="The review queue is not available">
        {view.reason}. A server keeps a queue when CLAIMSCOPE_FEEDBACK_DIR is set; the Docker setup in the README does this.
      </ErrorPanel>
    );
  }
  if (view.items.length === 0) {
    return (
      <EmptyState title="Nothing is waiting.">
        Run an investigation on a case file, then mark a finding right or wrong, or record a decision. It appears here.
      </EmptyState>
    );
  }
  const waiting = view.items.filter((item) => item.status === "pending");
  const settled = view.items.filter((item) => item.status !== "pending");
  return (
    <>
      <p role="status" className="text-sm text-ink-2">
        {plural(waiting.length, "item")} waiting, {settled.length} settled.
      </p>
      {problem ? (
        <p role="alert" className="mt-2 text-sm font-medium text-signal-ink">
          {problem}
        </p>
      ) : null}
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {[...waiting, ...settled].map((item) => (
          <Item key={item.id} item={item} onDecide={(id, status) => void decide(id, status)} />
        ))}
      </ul>
    </>
  );
}
