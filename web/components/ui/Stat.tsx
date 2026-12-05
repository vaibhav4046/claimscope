import type { ReactNode } from "react";

interface StatProps {
  label: string;
  value: ReactNode;
  /** Unit or qualifier set small beside the value. */
  unit?: string;
  note?: ReactNode;
  size?: "base" | "large";
}

/** Stats are description-list items, so they belong inside a StatList. */
export function StatList({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <dl className={`grid gap-x-8 gap-y-6 ${className}`}>{children}</dl>;
}

/** A measurement with its label above and a bottom rule: the GOV.UK stat panel, not a card. */
export function Stat({ label, value, unit, note, size = "base" }: StatProps) {
  return (
    <div className="border-b border-rule-strong pb-3">
      <dt className="label">{label}</dt>
      <dd className="mt-1">
        <span
          className={`num font-medium text-ink ${size === "large" ? "text-3xl leading-none" : "text-2xl leading-none"}`}
        >
          {value}
        </span>
        {unit ? <span className="ml-1.5 text-sm text-ink-3">{unit}</span> : null}
        {note ? <span className="mt-1.5 block text-xs text-ink-3">{note}</span> : null}
      </dd>
    </div>
  );
}
