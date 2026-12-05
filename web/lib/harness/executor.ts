/**
 * The investigation executor: the one place where tools run.
 *
 * Planners (the deterministic playbook and the LLM) never call a tool directly. They call
 * `call()`, which enforces the step and tool-call budgets, validates the input and output with
 * zod, retries a failed tool once, blocks an identical repeated call, numbers the evidence E1, E2
 * in call order, and emits a TraceEvent for everything that happens. A cancelled request (the
 * abort signal) stops every further step and call.
 */
import type { CaseFile, Evidence, GuardrailName, ToolName, TraceEvent } from "../contracts";
import { DEFAULT_LIMITS } from "./constants";
import type { HarnessData } from "./data";
import type { HarnessDeps } from "./deps";
import { lookupTool, type Tool, type ToolContext } from "./tools";

export interface Limits {
  /** Steps and tool calls one planner phase may use. */
  readonly maxSteps: number;
  readonly maxToolCalls: number;
  /** Ceilings across every phase of the run, so a fallback phase cannot double the spend. */
  readonly maxTotalSteps: number;
  readonly maxTotalToolCalls: number;
}

export type CallFailure = "invalid" | "failed" | "budget" | "loop" | "unknown_tool" | "disabled" | "aborted";

export type CallResult =
  | {
      readonly ok: true;
      readonly callId: string;
      readonly evidenceId: string;
      readonly summary: string;
      readonly output: unknown;
    }
  | {
      readonly ok: false;
      readonly callId: string;
      readonly reason: CallFailure;
      readonly error: string;
      /** For a blocked repeat, the evidence the identical earlier call produced. */
      readonly evidenceId?: string;
    };

export interface InvestigationInit {
  readonly caseFile: CaseFile;
  readonly deps: HarnessDeps;
  readonly data: HarnessData;
  readonly emit: (event: TraceEvent) => void;
  readonly limits?: Partial<Limits>;
  /** Tools this run may not use. Evals use it for ablations. */
  readonly disabledTools?: ReadonlySet<ToolName>;
  /** Aborts the run: no further step or tool call starts, and the model request is cancelled. */
  readonly signal?: AbortSignal;
  readonly now?: () => number;
}

function stableStringify(value: unknown): string {
  const sorted = (_key: string, v: unknown): unknown =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v;
  return JSON.stringify(value ?? {}, sorted);
}

export class Investigation {
  readonly caseFile: CaseFile;
  readonly deps: HarnessDeps;
  readonly data: HarnessData;
  private readonly sink: (event: TraceEvent) => void;
  private readonly disabled: ReadonlySet<ToolName>;
  private readonly now: () => number;
  private readonly startedAt: number;
  private readonly ledger: Evidence[] = [];
  /** Call key to the evidence it produced, or null when that call failed. */
  private readonly seen = new Map<string, string | null>();
  private limits: Limits;
  readonly signal: AbortSignal | undefined;
  private phaseSteps = 0;
  private phaseCalls = 0;
  private stepsTotal = 0;
  private callsTotal = 0;
  private callSeq = 0;

  constructor(init: InvestigationInit) {
    this.caseFile = init.caseFile;
    this.deps = init.deps;
    this.data = init.data;
    this.sink = init.emit;
    this.disabled = init.disabledTools ?? new Set();
    this.now = init.now ?? (() => performance.now());
    this.startedAt = this.now();
    this.limits = { ...DEFAULT_LIMITS, ...init.limits };
    this.signal = init.signal;
  }

  /** True once the request that started this run has been cancelled. */
  get aborted(): boolean {
    return this.signal?.aborted === true;
  }

  get evidence(): readonly Evidence[] {
    return this.ledger;
  }
  get steps(): number {
    return this.stepsTotal;
  }
  get toolCalls(): number {
    return this.callsTotal;
  }
  /** Steps a planner may take in one phase. */
  get stepBudget(): number {
    return this.limits.maxSteps;
  }

  isEnabled(tool: ToolName): boolean {
    return !this.disabled.has(tool);
  }

  /** Start a new budget phase. The ledger, the repeat-call memory and the totals against the ceilings carry over; the per-phase counters do not. */
  beginPhase(): void {
    this.phaseSteps = 0;
    this.phaseCalls = 0;
  }

  emit(event: TraceEvent): void {
    this.sink(event);
  }

  /** Milliseconds since the run started, for the `at` field of a trace event. */
  elapsed(): number {
    return Math.round(this.now() - this.startedAt);
  }

  guardrail(name: GuardrailName, outcome: "pass" | "warn" | "block", detail: string): void {
    this.emit({ type: "guardrail", name, outcome, detail, at: this.elapsed() });
  }

  /** Count a planner step against the budget. Returns false, with a trace event, when it is spent, and quietly when the run is cancelled. */
  step(rationale?: string): boolean {
    if (this.aborted) return false;
    const totalSpent = this.stepsTotal >= this.limits.maxTotalSteps;
    if (totalSpent || this.phaseSteps >= this.limits.maxSteps) {
      this.guardrail("budget", "block", totalSpent ? `total step ceiling of ${this.limits.maxTotalSteps} is spent` : `step budget of ${this.limits.maxSteps} is spent`);
      return false;
    }
    this.phaseSteps += 1;
    this.stepsTotal += 1;
    if (rationale !== undefined) this.annotate(rationale);
    return true;
  }

  /** Record what the planner says it is doing in the current step. */
  annotate(rationale: string): void {
    this.emit({ type: "plan", step: this.stepsTotal, rationale, at: this.elapsed() });
  }

  private toolContext(): ToolContext {
    return { caseFile: this.caseFile, deps: this.deps, data: this.data, evidence: this.ledger };
  }

  private fail(callId: string, reason: CallFailure, error: string, evidenceId?: string): CallResult {
    return { ok: false, callId, reason, error, ...(evidenceId === undefined ? {} : { evidenceId }) };
  }

  /** Run a tool by name. Never throws: every failure is a result and a trace event. */
  async call(name: string, rawInput: unknown): Promise<CallResult> {
    const callId = `call-${++this.callSeq}`;
    if (this.aborted) return this.fail(callId, "aborted", "the investigation was cancelled");
    const tool = lookupTool(name);
    if (tool === undefined || this.disabled.has(tool.name)) {
      const why = tool === undefined ? `unknown tool "${name.slice(0, 60)}"` : `tool ${tool.name} is disabled for this run`;
      this.guardrail("action_policy", "block", `${why}; the call was refused`);
      return this.fail(callId, tool === undefined ? "unknown_tool" : "disabled", why);
    }
    const totalSpent = this.callsTotal >= this.limits.maxTotalToolCalls;
    if (totalSpent || this.phaseCalls >= this.limits.maxToolCalls) {
      this.guardrail("budget", "block", totalSpent ? `total tool-call ceiling of ${this.limits.maxTotalToolCalls} is spent` : `tool-call budget of ${this.limits.maxToolCalls} is spent`);
      return this.fail(callId, "budget", "tool-call budget is spent");
    }
    this.phaseCalls += 1;
    this.callsTotal += 1;
    this.emit({ type: "tool_call", step: this.stepsTotal, callId, tool: tool.name, input: rawInput ?? {}, at: this.elapsed() });
    return this.execute(callId, tool, rawInput);
  }

  private execute(callId: string, tool: Tool, rawInput: unknown): CallResult {
    const key = `${tool.name}:${stableStringify(rawInput)}`;
    if (this.seen.has(key)) {
      const earlier = this.seen.get(key) ?? undefined;
      const detail = `identical ${tool.name} call repeated${earlier === undefined ? "" : `; reuse ${earlier}`}`;
      this.guardrail("loop_detection", "block", detail);
      this.emit({ type: "tool_result", callId, ok: false, evidenceId: null, summary: `blocked: ${detail}`, ms: 0, at: this.elapsed() });
      return this.fail(callId, "loop", detail, earlier);
    }
    const started = this.now();
    let run = tool.execute(rawInput, this.toolContext());
    if (!run.ok && run.retryable) run = tool.execute(rawInput, this.toolContext());
    const ms = Math.round(this.now() - started);
    this.seen.set(key, null);
    if (!run.ok) {
      this.emit({ type: "tool_result", callId, ok: false, evidenceId: null, summary: run.error, ms, at: this.elapsed() });
      return this.fail(callId, run.retryable ? "failed" : "invalid", run.error);
    }
    const evidenceId = `E${this.ledger.length + 1}`;
    this.ledger.push({ id: evidenceId, tool: tool.name, callId, summary: run.summary, data: run.output });
    this.seen.set(key, evidenceId);
    this.emit({ type: "tool_result", callId, ok: true, evidenceId, summary: run.summary, ms, at: this.elapsed() });
    return { ok: true, callId, evidenceId, summary: run.summary, output: run.output };
  }

  /**
   * Like call(), but an identical earlier successful call is reused instead of blocked. The
   * playbook uses it so that, after an LLM attempt, it can build on evidence already gathered.
   */
  async ensure(name: string, rawInput: unknown): Promise<CallResult> {
    const tool = lookupTool(name);
    const earlier = tool === undefined ? undefined : this.seen.get(`${tool.name}:${stableStringify(rawInput)}`);
    const entry = earlier === undefined || earlier === null ? undefined : this.ledger.find((e) => e.id === earlier);
    if (entry !== undefined) {
      return { ok: true, callId: entry.callId, evidenceId: entry.id, summary: entry.summary, output: entry.data };
    }
    return this.call(name, rawInput);
  }
}
