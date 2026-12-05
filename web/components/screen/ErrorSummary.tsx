"use client";

import { type Ref, useId } from "react";
import { plural } from "@/lib/format";
import { SCREEN_FIELD_LABELS, type ScreenErrors, type ScreenField } from "./screen-input";

interface ErrorSummaryProps {
  problems: readonly ScreenField[];
  errors: ScreenErrors;
  onPick: (field: ScreenField) => void;
  summaryRef: Ref<HTMLDivElement>;
}

/** Lists every problem at once. Each line is a button that moves focus to its field. */
export function ErrorSummary({ problems, errors, onPick, summaryRef }: ErrorSummaryProps) {
  const headingId = useId();
  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      role="group"
      aria-labelledby={headingId}
      className="enter border border-signal bg-signal-wash px-4 py-3 text-signal-ink"
    >
      <p id={headingId} className="font-serif text-lg">
        Fix {plural(problems.length, "field")} before screening
      </p>
      <ul className="mt-1 text-sm">
        {problems.map((field) => (
          <li key={field}>
            <button
              type="button"
              className="py-1 text-start underline underline-offset-2 hover:no-underline"
              onClick={() => onPick(field)}
            >
              {SCREEN_FIELD_LABELS[field]}: {errors[field]}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
