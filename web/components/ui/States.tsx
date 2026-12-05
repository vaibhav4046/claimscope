import type { ReactNode } from "react";

/** An empty result that says what happened and what to do next. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="border border-dashed border-rule-strong px-5 py-8">
      <p className="font-serif text-lg text-ink">{title}</p>
      {children ? <div className="mt-1.5 max-w-[62ch] text-sm text-ink-2">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** Failure state for an error boundary or a failed request. Announced to assistive technology. */
export function ErrorPanel({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="border border-signal bg-signal-wash px-5 py-5 text-signal-ink">
      <p className="font-serif text-lg">{title}</p>
      {children ? <div className="mt-1.5 max-w-[62ch] text-sm">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} style={style} />;
}

/** Layout-matched placeholder for a whole sheet while its data streams in. */
export function SheetSkeleton({ label }: { label: string }) {
  return (
    <div className="page-frame pt-14" role="status" aria-label={label}>
      <Skeleton className="h-14 w-2/3 max-w-xl" />
      <Skeleton className="mt-6 h-4 w-full max-w-md" />
      <Skeleton className="mt-8 h-14 w-full" />
      <div className="mt-12 grid gap-8 lg:grid-cols-[2fr_1fr]">
        <Skeleton className="h-96 w-full" />
        <div className="space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
