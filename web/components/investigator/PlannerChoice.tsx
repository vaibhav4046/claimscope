"use client";

import { useId } from "react";
import type { Planner } from "@/lib/contracts";

interface PlannerOptionCopy {
  value: Planner;
  title: string;
  summary: string;
  detail: string;
}

const OPTIONS: readonly PlannerOptionCopy[] = [
  {
    value: "playbook",
    title: "Playbook",
    summary: "Deterministic, reproducible, always available",
    detail: "A fixed sequence of tool calls chosen by rules. The same case gives the same trace every time.",
  },
  {
    value: "llm",
    title: "LLM",
    summary: "A language model picks the checks",
    detail: "A language model chooses which tools to call. On any error the run falls back to the playbook, and the trace says so.",
  },
];

const NO_MODEL = "No language model is set up on this server, so this cannot be chosen. The playbook does every check.";

function PlannerOption({
  option,
  available,
  checked,
  onSelect,
}: {
  option: PlannerOptionCopy;
  available: boolean;
  checked: boolean;
  onSelect: (planner: Planner) => void;
}) {
  const id = useId();
  return (
    <label className="flex cursor-pointer gap-3 border border-rule-strong bg-raised p-3 has-[:checked]:border-ink has-[:checked]:bg-paper-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70">
      <input
        type="radio"
        name="planner"
        value={option.value}
        checked={checked}
        disabled={!available}
        onChange={() => onSelect(option.value)}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-detail`}
        className="mt-1 size-4 shrink-0 accent-ink"
      />
      <span className="min-w-0">
        <span id={`${id}-name`} className="block text-sm font-semibold text-ink">
          {option.title}
        </span>
        <span className="block text-xs font-medium text-ink-3">{option.summary}</span>
        <span id={`${id}-detail`} className="mt-1 block text-sm text-ink-2">
          {available ? option.detail : NO_MODEL}
        </span>
      </span>
    </label>
  );
}

/** Radio group for the planner. Disabled while a run is in flight, so the trace always matches its choice. */
export function PlannerChoice({
  value,
  onChange,
  disabled,
  llmReady,
}: {
  value: Planner;
  onChange: (planner: Planner) => void;
  disabled: boolean;
  llmReady: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="label mb-2">Planner</legend>
      <div className="grid gap-3 @xl:grid-cols-2">
        {OPTIONS.map((option) => (
          <PlannerOption key={option.value} option={option} available={option.value !== "llm" || llmReady} checked={value === option.value} onSelect={onChange} />
        ))}
      </div>
    </fieldset>
  );
}
