"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { ScreenRequest } from "@/lib/contracts";
import { ErrorSummary } from "./ErrorSummary";
import { CountryField, NameField, TypeField, YearField } from "./ScreenFields";
import {
  SCREEN_FIELD_ORDER,
  type ScreenErrors,
  type ScreenField,
  type ScreenFormValues,
  validateScreenForm,
} from "./screen-input";

interface ScreenFormProps {
  values: ScreenFormValues;
  onChange: (next: ScreenFormValues) => void;
  onSubmit: (request: ScreenRequest) => void;
  onReset: () => void;
}

/**
 * Moves focus to the error summary after a failed submit, so a keyboard or screen-reader user
 * lands on the list. The counter forces a render when the errors were already showing.
 */
function useSummaryFocus() {
  const summaryRef = useRef<HTMLDivElement>(null);
  const wanted = useRef(false);
  const [, setRequests] = useState(0);
  useEffect(() => {
    if (!wanted.current) return;
    wanted.current = false;
    summaryRef.current?.focus();
  });
  const request = useCallback(() => {
    wanted.current = true;
    setRequests((count) => count + 1);
  }, []);
  return { summaryRef, request };
}

/** Checks on submit, then keeps the messages live so each one clears the moment it is fixed. */
export function ScreenForm({ values, onChange, onSubmit, onReset }: ScreenFormProps) {
  const [showErrors, setShowErrors] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const summary = useSummaryFocus();

  const validation = validateScreenForm(values);
  const errors: ScreenErrors = showErrors && !validation.ok ? validation.errors : {};
  const problems = SCREEN_FIELD_ORDER.filter((field) => errors[field] !== undefined);

  const set = (field: ScreenField) => (value: string) => onChange({ ...values, [field]: value });

  function focusField(field: ScreenField) {
    const control = formRef.current?.elements.namedItem(field);
    if (control instanceof HTMLElement) control.focus();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (validation.ok) {
      setShowErrors(false);
      onSubmit(validation.request);
      return;
    }
    setShowErrors(true);
    summary.request();
  }

  function handleReset() {
    setShowErrors(false);
    onReset();
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate aria-label="Screen a payee name" className="space-y-5">
      {problems.length > 0 ? (
        <ErrorSummary problems={problems} errors={errors} summaryRef={summary.summaryRef} onPick={focusField} />
      ) : null}
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-3">
        <NameField value={values.name} error={errors.name} onChange={set("name")} />
        <YearField value={values.yearOfBirth} error={errors.yearOfBirth} onChange={set("yearOfBirth")} />
        <CountryField value={values.country} error={errors.country} onChange={set("country")} />
        <TypeField value={values.type} error={errors.type} onChange={set("type")} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary">
          <Icon name="search" size={16} />
          Screen name
        </button>
        <button type="button" className="btn btn-quiet" onClick={handleReset}>
          Clear form
        </button>
      </div>
    </form>
  );
}
