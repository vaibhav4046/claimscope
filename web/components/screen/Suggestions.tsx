"use client";

import { useId } from "react";
import type { ScreenEntityType } from "./screen-input";

export interface Suggestion {
  name: string;
  /** Null when the live panel's type is not one the form offers. */
  type: ScreenEntityType | null;
  regime: string;
}

interface SuggestionsProps {
  items: readonly Suggestion[];
  onPick: (item: Suggestion) => void;
}

/** One-click starting points, read from the live panel so they are always current entries. */
export function Suggestions({ items, onPick }: SuggestionsProps) {
  const headingId = useId();
  if (items.length === 0) return null;
  return (
    <div role="group" aria-labelledby={headingId} className="mt-8 border-t border-rule pt-4">
      <p id={headingId} className="label">
        Try a recent designation
      </p>
      <p className="mt-1 text-xs text-ink-3">
        The newest additions to the UK list, read from the live panel. Choose one to fill the form and screen it.
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.name} className="max-w-full">
            <button
              type="button"
              className="btn btn-quiet max-w-full flex-wrap text-start"
              onClick={() => onPick(item)}
            >
              <span className="[overflow-wrap:anywhere]">{item.name}</span>
              <span className="font-normal text-ink-3">{item.regime}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
