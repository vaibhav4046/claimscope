import Link from "next/link";
import { formatInt } from "@/lib/format";

interface RingPagerProps {
  page: number;
  totalPages: number;
  from: number;
  to: number;
  total: number;
  /** Address of any page of the same sort, with the selected ring kept. */
  hrefFor: (page: number) => string;
}

function Step({ href, label, disabled }: { href: string; label: string; disabled: boolean }) {
  const shared = "inline-flex min-h-9 items-center rounded-control border px-3 text-sm font-medium no-underline";
  if (disabled) {
    return (
      <span aria-disabled="true" className={`${shared} border-rule text-ink-3`}>
        {label}
      </span>
    );
  }
  return (
    <Link href={href} className={`${shared} border-rule-strong text-ink hover:bg-paper-2`}>
      {label}
    </Link>
  );
}

/** Previous and next as links, so each page has its own address and works without scripts. */
export function RingPager({ page, totalPages, from, to, total, hrefFor }: RingPagerProps) {
  return (
    <nav aria-label="Ring list pages" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-2" aria-live="polite">
        Showing <span className="num text-ink">{formatInt(from)}</span> to <span className="num text-ink">{formatInt(to)}</span> of{" "}
        <span className="num text-ink">{formatInt(total)}</span> rings. Page <span className="num text-ink">{formatInt(page)}</span> of{" "}
        <span className="num text-ink">{formatInt(totalPages)}</span>.
      </p>
      <div className="flex gap-2">
        <Step href={hrefFor(1)} label="First" disabled={page <= 1} />
        <Step href={hrefFor(page - 1)} label="Previous" disabled={page <= 1} />
        <Step href={hrefFor(page + 1)} label="Next" disabled={page >= totalPages} />
        <Step href={hrefFor(totalPages)} label="Last" disabled={page >= totalPages} />
      </div>
    </nav>
  );
}
