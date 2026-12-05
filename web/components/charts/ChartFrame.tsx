import type { ReactNode } from "react";

interface ChartFrameProps {
  /** The finding as a sentence, set as the chart headline. */
  title: string;
  subtitle?: ReactNode;
  /** Where the numbers come from, with licence or as-of date. Always shown under the chart. */
  source: ReactNode;
  /** Same numbers as the chart in a table, for screen readers and for checking. */
  table?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A chart is an authored object: headline sentence, drawing, source line, data table. */
export function ChartFrame({ title, subtitle, source, table, children, className = "" }: ChartFrameProps) {
  return (
    <figure className={`min-w-0 ${className}`}>
      <figcaption>
        <p className="font-serif text-lg leading-snug text-ink">{title}</p>
        {subtitle ? <p className="mt-1 text-sm text-ink-2">{subtitle}</p> : null}
      </figcaption>
      <div className="mt-4">{children}</div>
      <p className="mt-3 border-t border-rule pt-2 text-xs text-ink-3">{source}</p>
      {table ? (
        <details className="mt-2 text-sm">
          <summary className="inline-block py-1 text-xs font-medium text-data underline underline-offset-2">
            View the numbers as a table
          </summary>
          <div className="mt-2 max-h-72 overflow-auto border border-rule">{table}</div>
        </details>
      ) : null}
    </figure>
  );
}
