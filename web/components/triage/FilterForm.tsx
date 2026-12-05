import Link from "next/link";
import { QueryForm } from "./QueryForm";
import { humanise } from "@/lib/format";
import { Field } from "@/components/ui/Field";
import { BANDS, CLAIM_TYPES, CONFORMAL_LABELS, SCENARIO_CODES, SPLITS, TRAP_CATEGORIES } from "@/lib/contracts";
import { CASE_SORTS } from "@/lib/data/case-list";
import { BAND_LABEL, CLAIM_TYPE_LABEL, CONFORMAL_LABEL, scenarioLabel, trapLabel } from "@/lib/triage/labels";
import type { TriageState } from "@/lib/triage/query";

const SORT_LABEL: Record<(typeof CASE_SORTS)[number], string> = {
  risk: "Fraud probability",
  expected_loss: "Expected loss",
  amount: "Amount claimed",
  loss_date: "Loss date",
  id: "Claim number",
};

interface SelectProps {
  name: string;
  value: string | undefined;
  options: readonly { value: string; label: string }[];
  anyLabel?: string;
  id: string;
  describedBy?: string;
}

function Select({ name, value, options, anyLabel, id, describedBy }: SelectProps) {
  return (
    <select id={id} name={name} defaultValue={value ?? ""} aria-describedby={describedBy} className="input">
      {anyLabel ? <option value="">{anyLabel}</option> : null}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const toOptions = (values: readonly string[], label: (value: string) => string) =>
  values.map((value) => ({ value, label: label(value) }));

/**
 * A plain GET form: the browser puts every choice in the query string, so the queue works without
 * script, is keyboard friendly by default, and each view is a shareable link.
 */
export function FilterForm({ state }: { state: TriageState }) {
  return (
    <QueryForm label="Filter and sort the queue" className="border border-rule-strong bg-paper-2 p-4">
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search" hint="Claim number or claimant name">
          {({ id, describedBy }) => (
            <input id={id} name="q" type="search" defaultValue={state.search} aria-describedby={describedBy} className="input" maxLength={60} autoComplete="off" />
          )}
        </Field>
        <Field label="Risk band">
          {({ id }) => <Select id={id} name="band" value={state.band} anyLabel="Any band" options={toOptions(BANDS, (v) => BAND_LABEL[v as keyof typeof BAND_LABEL])} />}
        </Field>
        <Field label="Claim type">
          {({ id }) => <Select id={id} name="type" value={state.claimType} anyLabel="Any type" options={toOptions(CLAIM_TYPES, (v) => CLAIM_TYPE_LABEL[v as keyof typeof CLAIM_TYPE_LABEL])} />}
        </Field>
        <Field label="Conformal label" hint="Flag, clear or uncertain at 90 percent coverage">
          {({ id, describedBy }) => <Select id={id} describedBy={describedBy} name="conformal" value={state.conformal} anyLabel="Any label" options={toOptions(CONFORMAL_LABELS, (v) => CONFORMAL_LABEL[v as keyof typeof CONFORMAL_LABEL])} />}
        </Field>
        <Field label="Trap cohort" hint="Simulated ground truth, hidden on the case file">
          {({ id, describedBy }) => <Select id={id} describedBy={describedBy} name="trap" value={state.trap} anyLabel="Any cohort" options={toOptions(TRAP_CATEGORIES, trapLabel)} />}
        </Field>
        <Field label="Scenario fired">
          {({ id }) => <Select id={id} name="scenario" value={state.scenario} anyLabel="Any scenario" options={toOptions(SCENARIO_CODES, scenarioLabel)} />}
        </Field>
        <Field label="Sort by">
          {({ id }) => <Select id={id} name="sort" value={state.sort} options={toOptions(CASE_SORTS, (v) => SORT_LABEL[v as keyof typeof SORT_LABEL])} />}
        </Field>
        <Field label="Split" hint="Ranks are within the test split">
          {({ id, describedBy }) => <Select id={id} describedBy={describedBy} name="split" value={state.split} options={toOptions(SPLITS, humanise)} />}
        </Field>
      </div>
      <input type="hidden" name="order" value={state.order} />
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="ring" value="1" defaultChecked={state.ringOnly} className="h-4 w-4 accent-[var(--data)]" />
          Only claims that belong to a ring
        </label>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary">
            Apply filters
          </button>
          <Link href="/triage" className="btn btn-quiet no-underline">
            Reset
          </Link>
        </div>
      </div>
    </QueryForm>
  );
}
