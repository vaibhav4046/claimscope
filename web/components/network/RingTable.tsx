"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/ui/Icon";
import type { SortDir, SortKey } from "@/app/network/search-params";
import { formatGbp, formatInt, formatPercent } from "@/lib/format";

/** One ring as the ledger shows it. Plain values only, because this crosses the server boundary. */
export interface RingRow {
  id: string;
  size: number;
  totalClaimed: number;
  score: number;
  linkText: string;
  weakLinksOnly: boolean;
  truthFraudShare: number;
  /** Where the ring id link goes: the same sort and page, with this ring selected. */
  href: string;
}

interface RingTableProps {
  rows: readonly RingRow[];
  sort: SortKey;
  dir: SortDir;
  /** Address each header button goes to, already worked out with the direction flip. */
  sortHrefs: Readonly<Record<SortKey, string>>;
  selectedId: string | null;
  /** Describes the table for assistive technology: sort order and page. */
  summary: string;
}

function ariaSort(active: boolean, dir: SortDir): "ascending" | "descending" | "none" {
  if (!active) return "none";
  return dir === "asc" ? "ascending" : "descending";
}

interface SortHeaderProps {
  label: string;
  active: boolean;
  dir: SortDir;
  onPress: () => void;
}

function SortHeader({ label, active, dir, onPress }: SortHeaderProps) {
  return (
    <th scope="col" aria-sort={ariaSort(active, dir)} className="is-num">
      <button
        type="button"
        onClick={onPress}
        className="-my-1 -mr-1 inline-flex min-h-9 items-center gap-1.5 rounded-control px-1 font-semibold text-ink-2 hover:text-ink"
      >
        {label}
        <Icon name={active && dir === "asc" ? "sortUp" : "sortDown"} size={14} className={active ? "text-ink" : "text-ink-3 opacity-60"} />
      </button>
    </th>
  );
}

function ScoreCell({ score, dashed }: { score: number; dashed: boolean }) {
  return (
    <span className="flex items-center justify-end gap-2.5">
      <span
        aria-hidden="true"
        className={`block h-2 w-20 bg-paper-2 ${dashed ? "outline-1 -outline-offset-1 outline-dashed outline-rule-strong" : ""}`}
      >
        <span className={`block h-full ${dashed ? "bg-data-2" : "bg-data"}`} style={{ width: `${(score * 100).toFixed(1)}%` }} />
      </span>
      <span className="num w-10 text-end text-ink">{score.toFixed(2)}</span>
    </span>
  );
}

function RingTag({ weakOnly }: { weakOnly: boolean }) {
  if (weakOnly) {
    return (
      <span className="tag border-dashed" title="Households and busy repairers share addresses and suppliers innocently">
        Weak links only
      </span>
    );
  }
  return <span className="tag">Strong links</span>;
}

/**
 * The ring ledger. Sorting and paging are URL state: the header buttons navigate, so a sorted view
 * can be linked to and the back button works. The one piece of local state is the ground-truth
 * reveal, which is deliberately not in the URL: it should be off every time someone opens the page.
 */
export function RingTable({ rows, sort, dir, sortHrefs, selectedId, summary }: RingTableProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [revealed, setRevealed] = useState(false);
  const go = (href: string) => startTransition(() => router.push(href, { scroll: false }));

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2 pb-3">
        <label className="inline-flex min-h-9 items-center gap-2.5 text-sm font-medium text-ink">
          <input
            type="checkbox"
            checked={revealed}
            onChange={(event) => setRevealed(event.target.checked)}
            className="size-4 accent-ink"
          />
          Reveal simulated ground truth
        </label>
        <p className="max-w-[56ch] text-xs text-ink-3">
          Claims are simulated, so each ring has a known share of injected fraud. It is hidden by default because an
          investigator never has it, and it is never an input to the score.
        </p>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Rings of linked claims, scrolls sideways on narrow screens">
        <table className={`ledger ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
          <caption className="sr-only">{summary}</caption>
          <thead>
            <tr>
              <th scope="col">Ring</th>
              <SortHeader label="Claims" active={sort === "size"} dir={dir} onPress={() => go(sortHrefs.size)} />
              <th scope="col" className="is-num">
                Total claimed
              </th>
              <SortHeader label="Score" active={sort === "score"} dir={dir} onPress={() => go(sortHrefs.score)} />
              <th scope="col">Shared items</th>
              <th scope="col">Type</th>
              {revealed ? (
                <th scope="col" className="is-num">
                  Ground truth fraud share
                  <span className="block text-xs font-normal text-ink-3">simulated</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const selected = row.id === selectedId;
              const edge = row.weakLinksOnly ? "border-dashed" : "";
              return (
                <tr key={row.id} className={selected ? "bg-data-wash" : ""}>
                  <td className={`border-l-[3px] ${selected ? "border-l-ink" : "border-l-transparent"} ${edge}`}>
                    <Link href={row.href} aria-current={selected ? "true" : undefined} className="num font-medium">
                      {row.id}
                    </Link>
                  </td>
                  <td className={`is-num num ${edge}`}>{formatInt(row.size)}</td>
                  <td className={`is-num num ${edge}`}>{formatGbp(row.totalClaimed)}</td>
                  <td className={`is-num ${edge}`}>
                    <ScoreCell score={row.score} dashed={row.weakLinksOnly} />
                  </td>
                  <td className={`text-ink-2 ${edge}`}>{row.linkText}</td>
                  <td className={edge}>
                    <RingTag weakOnly={row.weakLinksOnly} />
                  </td>
                  {revealed ? <td className={`is-num num ${edge}`}>{formatPercent(row.truthFraudShare, 0)}</td> : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
