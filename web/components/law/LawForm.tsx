"use client";

import { type FormEvent, useId, useRef, useState } from "react";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { parseResultCount, RESULT_COUNTS, type ResultCount, validateLawQuery } from "./law-input";

/** Search prompts, not data: plain-English descriptions of conduct that each point at one Act in the corpus. */
const EXAMPLE_QUERIES = [
  "dishonestly making a false representation",
  "what an insurer can do about a fraudulent claim",
  "damages for whiplash injuries",
  "using a motor vehicle without insurance",
  "concealing criminal property",
] as const;

interface LawFormProps {
  query: string;
  count: ResultCount;
  /** True when the address already held a query, so a bad one shows its message straight away. */
  startsTouched: boolean;
  onQueryChange: (query: string) => void;
  onCountChange: (count: ResultCount) => void;
  onSearch: (query: string, count: ResultCount) => void;
}

function Examples({ onPick }: { onPick: (query: string) => void }) {
  const headingId = useId();
  return (
    <div role="group" aria-labelledby={headingId} className="mt-5">
      <p id={headingId} className="label">
        Try an example
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {EXAMPLE_QUERIES.map((example) => (
          <li key={example} className="max-w-full">
            <button type="button" className="btn btn-quiet max-w-full text-start" onClick={() => onPick(example)}>
              {example}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One query box and a results count. Checked on submit, then live, like the Screen form. */
export function LawForm({ query, count, startsTouched, onQueryChange, onCountChange, onSearch }: LawFormProps) {
  const [touched, setTouched] = useState(startsTouched);
  const inputRef = useRef<HTMLInputElement>(null);
  const check = validateLawQuery(query);
  const error = touched && !check.ok ? check.message : undefined;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (check.ok) onSearch(check.query, count);
    else inputRef.current?.focus();
  }

  function handleExample(example: string) {
    onQueryChange(example);
    setTouched(false);
    onSearch(example, count);
  }

  return (
    <form role="search" aria-label="Statute search" onSubmit={handleSubmit} noValidate>
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-[minmax(0,1fr)_6rem_auto]">
        <Field
          label="Search the statutes"
          hint="Plain words work best. Word endings are ignored, so insure, insurer and insured match each other."
          error={error}
        >
          {({ id, describedBy, invalid }) => (
            <input
              ref={inputRef}
              id={id}
              className="input"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
            />
          )}
        </Field>
        <Field label="Results">
          {({ id, describedBy }) => (
            <select
              id={id}
              className="input num"
              aria-describedby={describedBy}
              value={count}
              onChange={(event) => onCountChange(parseResultCount(event.target.value))}
            >
              {RESULT_COUNTS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div>
          {/* Same classes as a field label, so the button lines up with the controls beside it. */}
          <span aria-hidden="true" className="mb-1 hidden select-none text-sm sm:block">
            &nbsp;
          </span>
          <button type="submit" className="btn btn-primary w-full sm:w-auto">
            <Icon name="search" size={16} />
            Search
          </button>
        </div>
      </div>
      <Examples onPick={handleExample} />
    </form>
  );
}
