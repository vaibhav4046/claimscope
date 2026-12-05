import type { ReactNode } from "react";

interface EvalSectionProps {
  id: string;
  title: string;
  caption?: ReactNode;
  /** Provenance tags for the whole section. */
  aside?: ReactNode;
  children: ReactNode;
}

/**
 * A chapter of the Evals sheet. Same ruled-top structure as the shared Section, but it carries its
 * own id for the jump list and sits inside the page's two-column layout instead of its own frame.
 */
export function EvalSection({ id, title, caption, aside, children }: EvalSectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-16 first:mt-0">
      <div className="border-t border-ink pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id={`${id}-title`} className="section-title">
            {title}
          </h2>
          {aside ? <div className="flex flex-wrap items-center gap-2">{aside}</div> : null}
        </div>
        {caption ? <p className="mt-1.5 max-w-[70ch] text-sm text-ink-2">{caption}</p> : null}
        <div className="mt-6 space-y-12">{children}</div>
      </div>
    </section>
  );
}

interface SubSectionProps {
  id: string;
  title: string;
  /** The finding as a sentence computed from the data, shown under the title. */
  lead?: ReactNode;
  /** Reading notes under the content. */
  note?: ReactNode;
  children: ReactNode;
}

export function SubSection({ id, title, lead, note, children }: SubSectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="border-t border-rule pt-4">
      <h3 id={`${id}-title`} className="text-md font-semibold text-ink">
        {title}
      </h3>
      {lead ? <p className="mt-1.5 max-w-[70ch] font-serif text-lg leading-snug text-ink">{lead}</p> : null}
      <div className="mt-4">{children}</div>
      {note ? <div className="mt-3 max-w-[70ch] text-sm text-ink-2">{note}</div> : null}
    </section>
  );
}

/** Wide tables scroll inside this region instead of widening the page. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto" role="region" tabIndex={0} aria-label={`${label}. Scrolls sideways on narrow screens.`}>
      {children}
    </div>
  );
}
