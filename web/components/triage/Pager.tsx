import Link from "next/link";
import { formatInt } from "@/lib/format";
import { PAGE_SIZE, triageHref, type TriageState } from "@/lib/triage/query";

/** Previous and next as real links, so paging works with the keyboard, without script, and in history. */
export function Pager({ state, total }: { state: TriageState; total: number }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(state.page, pages);
  const link = (target: number, label: string, enabled: boolean) =>
    enabled ? (
      <Link href={triageHref({ ...state, page: target })} className="btn btn-quiet no-underline" rel={target > page ? "next" : "prev"}>
        {label}
      </Link>
    ) : (
      <span className="btn btn-quiet opacity-50" aria-disabled="true">
        {label}
      </span>
    );
  return (
    <nav aria-label="Pagination" className="mt-5 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-ink-2">
        Page <span className="num">{formatInt(page)}</span> of <span className="num">{formatInt(pages)}</span>
      </p>
      <div className="flex gap-2">
        {link(page - 1, "Previous page", page > 1)}
        {link(page + 1, "Next page", page < pages)}
      </div>
    </nav>
  );
}
