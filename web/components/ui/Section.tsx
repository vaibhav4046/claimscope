import type { ReactNode } from "react";

interface SectionProps {
  id: string;
  title: string;
  /** Short sentence under the heading. */
  caption?: ReactNode;
  /** Right-aligned slot in the heading row, usually a Provenance tag. */
  aside?: ReactNode;
  /** Vertical rhythm: tight inside dense panels, loose between chapters. */
  spacing?: "tight" | "base" | "loose";
  children: ReactNode;
  className?: string;
}

const SPACING = { tight: "mt-8", base: "mt-12", loose: "mt-20" } as const;

/** A ruled section of a sheet. The top rule is the structure; there is no card around it. */
export function Section({ id, title, caption, aside, spacing = "base", children, className = "" }: SectionProps) {
  return (
    <section aria-labelledby={`${id}-title`} className={`page-frame ${SPACING[spacing]} ${className}`}>
      <div className="border-t border-ink pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id={`${id}-title`} className="section-title">
            {title}
          </h2>
          {aside ? <div className="flex flex-wrap items-center gap-2">{aside}</div> : null}
        </div>
        {caption ? <p className="mt-1.5 max-w-[70ch] text-sm text-ink-2">{caption}</p> : null}
        <div className="mt-5">{children}</div>
      </div>
    </section>
  );
}
