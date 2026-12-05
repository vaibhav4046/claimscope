"use client";

import { useState, type ReactNode } from "react";
import { Field } from "@/components/ui/Field";
import type { Contribution, FeatureSpec } from "@/lib/contracts";
import { humanise } from "@/lib/format";
import { formatFeatureValue, formatSigned } from "./contributionLayout";
import { filterFeatures, groupFeatures } from "./whatIfLogic";

/** The editable inputs: the twelve that moved the baseline most, then every other feature behind a filter. */

const INPUT_GRID = "grid gap-x-6 gap-y-5 @xl:grid-cols-2 @4xl:grid-cols-3";

interface FeatureInputProps {
  name: string;
  baseline: number;
  spec: FeatureSpec | undefined;
  contribution: number | undefined;
  draft: string | undefined;
  changed: boolean;
  invalid: boolean;
  onEdit: (name: string, text: string) => void;
}

function FeatureInput({ name, baseline, spec, contribution, draft, changed, invalid, onEdit }: FeatureInputProps) {
  const value = draft ?? String(baseline);
  const hint = (
    <>
      {spec?.description ? <span className="block">{spec.description}</span> : null}
      <span className="num block">
        baseline {formatFeatureValue(baseline)}
        {contribution === undefined ? "" : `, contribution ${formatSigned(contribution)}`}
      </span>
      {changed ? <span className="tag mt-1">Changed</span> : null}
    </>
  );
  const tone = `input num ${changed ? "border-ink bg-data-wash" : ""}`;
  return (
    <Field label={humanise(name)} hint={hint} error={invalid ? "Enter a number." : null} className="min-w-0">
      {({ id, describedBy, invalid: isInvalid }) =>
        spec?.kind === "binary" ? (
          <select id={id} value={value} onChange={(event) => onEdit(name, event.target.value)} aria-describedby={describedBy} className={tone}>
            <option value="0">0 (no)</option>
            <option value="1">1 (yes)</option>
          </select>
        ) : (
          <input
            id={id}
            type="number"
            inputMode="decimal"
            step={spec?.kind === "count" ? 1 : "any"}
            value={value}
            onChange={(event) => onEdit(name, event.target.value)}
            aria-invalid={isInvalid}
            aria-describedby={describedBy}
            className={tone}
          />
        )
      }
    </Field>
  );
}

function MoreFeatures({
  names,
  descriptions,
  render,
}: {
  names: readonly string[];
  descriptions: Readonly<Record<string, string>>;
  render: (name: string) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const shown = filterFeatures(names, query, descriptions);
  return (
    <details className="mt-6 border-t border-rule pt-2">
      <summary className="inline-block py-1.5 text-sm font-medium text-data underline underline-offset-2">
        All features ({names.length} more)
      </summary>
      <div className="mt-3 max-w-md">
        <Field label="Filter features" hint="Matches names and descriptions.">
          {({ id, describedBy }) => (
            <input
              id={id}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-describedby={describedBy}
              className="input"
            />
          )}
        </Field>
      </div>
      <p role="status" className="mt-2 text-xs text-ink-3">
        Showing {shown.length} of {names.length}.
      </p>
      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-ink-2">No feature matches that text. Clear the filter to see them all.</p>
      ) : (
        <div className={`mt-4 ${INPUT_GRID}`}>{shown.map(render)}</div>
      )}
    </details>
  );
}

export interface WhatIfInputsProps {
  features: Readonly<Record<string, number>>;
  specs: readonly FeatureSpec[] | undefined;
  contributions: readonly Contribution[];
  drafts: Readonly<Record<string, string>>;
  /** Features whose typed value differs from the baseline. */
  overrides: Readonly<Record<string, number>>;
  invalid: readonly string[];
  onEdit: (name: string, text: string) => void;
}

export function WhatIfInputs({ features, specs, contributions, drafts, overrides, invalid, onEdit }: WhatIfInputsProps) {
  const specByName = new Map((specs ?? []).map((spec) => [spec.name, spec]));
  const descriptions = Object.fromEntries((specs ?? []).map((spec) => [spec.name, spec.description]));
  const contributionByName = new Map(contributions.map((item) => [item.feature, item.contribution]));
  const { primary, rest } = groupFeatures(features, contributions);

  const renderInput = (name: string) => (
    <FeatureInput
      key={name}
      name={name}
      baseline={features[name]}
      spec={specByName.get(name)}
      contribution={contributionByName.get(name)}
      draft={drafts[name]}
      changed={Object.hasOwn(overrides, name)}
      invalid={invalid.includes(name)}
      onEdit={onEdit}
    />
  );

  return (
    <>
      <div className={`mt-5 ${INPUT_GRID}`}>{primary.map(renderInput)}</div>
      {rest.length > 0 ? <MoreFeatures names={rest} descriptions={descriptions} render={renderInput} /> : null}
    </>
  );
}
