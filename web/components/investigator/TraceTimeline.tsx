import type { InvestigationReport } from "@/lib/contracts";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import { formatInt, plural } from "@/lib/format";
import { RECOMMENDATION_LABELS, prettyJson } from "./reportCopy";
import { GUARDRAIL_LABELS, OUTCOME_WORDS, TOOL_LABELS, splitQuoted, summariseInput } from "./traceCopy";
import type { GuardrailRow, PlanRow, ToolResultPart, ToolRow, TraceRow } from "./traceState";

/**
 * The live record of a run, drawn on a vertical rule. Each row enters with the .enter class as it
 * streams in: this is the one choreographed motion in the app, because it explains the steps.
 * Rows that carry evidence get an anchor, so report citations can move focus straight to them.
 */
const ITEM = "enter relative pb-6 ps-6 last:pb-1";

function Marker({ className }: { className: string }) {
  return <span aria-hidden="true" className={`absolute -start-[5px] top-[0.3rem] block size-[9px] ${className}`} />;
}

function RowMeta({ label, at }: { label: string; at?: number }) {
  return (
    <p className="flex items-baseline justify-between gap-3">
      <span className="label">{label}</span>
      {at === undefined ? null : <span className="num text-xs text-ink-3">{`+${(at / 1000).toFixed(1)} s`}</span>}
    </p>
  );
}

function PlanItem({ row }: { row: PlanRow }) {
  return (
    <li className={ITEM}>
      <Marker className="border border-ink bg-paper" />
      <RowMeta label={`Plan, step ${row.step}`} at={row.at} />
      <p className="doc-text mt-1 text-base">{row.rationale}</p>
    </li>
  );
}

function ToolInput({ input }: { input: unknown }) {
  return (
    <>
      <p className="num mt-0.5 break-words text-xs text-ink-3">{summariseInput(input)}</p>
      <details className="mt-0.5">
        <summary className="inline-block py-1 text-xs font-medium text-data underline underline-offset-2">Full input</summary>
        <pre
          role="region"
          aria-label="Full tool input"
          tabIndex={0}
          className="num mt-1 max-h-56 overflow-auto border border-rule bg-paper-2 p-2 text-xs"
        >
          {prettyJson(input)}
        </pre>
      </details>
    </>
  );
}

function ToolOutcome({ result }: { result: ToolResultPart | null }) {
  if (!result) return <Skeleton className="mt-2 h-4 w-52 max-w-full" />;
  return (
    <div className="enter mt-1.5">
      <p className="text-sm text-ink">{result.summary}</p>
      <p className="mt-1.5 flex flex-wrap items-center gap-2">
        {result.evidenceId ? (
          <span className="tag">
            <Icon name="file" size={12} />
            <span>Evidence</span>
            <span className="num">{result.evidenceId}</span>
          </span>
        ) : null}
        {result.ok ? null : (
          <span className="tag border-dashed text-ink">
            <Icon name="alert" size={12} />
            Failed
          </span>
        )}
        <span className="num text-xs text-ink-3">{formatInt(result.ms)} ms</span>
      </p>
    </div>
  );
}

function ToolItem({ row }: { row: ToolRow }) {
  const evidenceId = row.result?.evidenceId ?? null;
  const failed = row.result?.ok === false;
  return (
    <li
      id={evidenceId ? `evidence-${evidenceId}` : undefined}
      tabIndex={evidenceId ? -1 : undefined}
      className={`${ITEM} focus:bg-data-wash`}
    >
      <Marker className={failed ? "border-2 border-ink bg-paper" : "bg-ink"} />
      <RowMeta label={row.call ? `Tool call, step ${row.call.step}` : "Tool result"} at={row.call?.at ?? row.result?.at} />
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="num text-sm font-medium text-ink">{row.call?.tool ?? `call ${row.callId}`}</span>
        <span className="text-sm text-ink-2">{row.call ? TOOL_LABELS[row.call.tool] : "Result with no recorded call"}</span>
      </p>
      {row.call ? <ToolInput input={row.call.input} /> : null}
      <ToolOutcome result={row.result} />
    </li>
  );
}

/** Pass, warn and block differ by icon, word, fill and border style, so none relies on colour. */
const OUTCOME_STYLE = {
  pass: { icon: "check", tag: "border-ok bg-ok-wash text-ok", marker: "bg-ok" },
  warn: { icon: "alert", tag: "border-dashed border-ink-3 bg-paper-2 text-ink", marker: "border border-dashed border-ink bg-paper" },
  block: { icon: "close", tag: "border-signal bg-signal-wash font-semibold text-signal-ink", marker: "bg-signal" },
} as const satisfies Record<GuardrailRow["outcome"], { icon: IconName; tag: string; marker: string }>;

/** Only quoted text in an instruction-like finding is untrusted text the harness flagged. */
function GuardrailDetail({ row }: { row: GuardrailRow }) {
  if (row.name !== "injection_pattern" || row.outcome === "pass") return <>{row.detail}</>;
  return (
    <>
      {splitQuoted(row.detail).map((segment, index) =>
        segment.flagged ? (
          <mark key={index} className="flagged">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

function GuardrailItem({ row }: { row: GuardrailRow }) {
  const style = OUTCOME_STYLE[row.outcome];
  return (
    <li className={ITEM}>
      <Marker className={style.marker} />
      <RowMeta label="Guardrail" at={row.at} />
      <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className={`tag ${style.tag}`}>
          <Icon name={style.icon} size={12} />
          {OUTCOME_WORDS[row.outcome]}
        </span>
        <span className="text-sm font-medium text-ink">{GUARDRAIL_LABELS[row.name]}</span>
      </p>
      <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
        <GuardrailDetail row={row} />
      </p>
    </li>
  );
}

function FinalItem({ report }: { report: InvestigationReport }) {
  return (
    <li className={ITEM}>
      <Marker className="border-2 border-ink bg-ink" />
      <RowMeta label="Report filed" />
      <p className="mt-1 font-serif text-lg leading-snug text-ink">{RECOMMENDATION_LABELS[report.recommendation]}</p>
      <p className="mt-1 text-sm text-ink-2">
        {plural(report.steps, "step")} and {plural(report.toolCalls, "tool call")}.{" "}
        <a href="#investigation-report">Read the report</a>
      </p>
    </li>
  );
}

/** A skeleton row says another step is coming without a spinner. */
function PendingItem() {
  return (
    <li aria-hidden="true" className={ITEM}>
      <Marker className="border border-dashed border-ink-3 bg-paper" />
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-2 h-4 w-64 max-w-full" />
    </li>
  );
}

function TimelineItem({ row }: { row: TraceRow }) {
  if (row.kind === "plan") return <PlanItem row={row} />;
  if (row.kind === "guardrail") return <GuardrailItem row={row} />;
  return <ToolItem row={row} />;
}

interface TraceTimelineProps {
  rows: readonly TraceRow[];
  report: InvestigationReport | null;
  running: boolean;
}

export function TraceTimeline({ rows, report, running }: TraceTimelineProps) {
  return (
    <ol aria-label="Investigation trace" className="ms-1 border-s border-rule-strong">
      {rows.map((row) => (
        <TimelineItem key={row.key} row={row} />
      ))}
      {report ? <FinalItem report={report} /> : null}
      {running ? <PendingItem /> : null}
    </ol>
  );
}
