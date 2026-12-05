import { EmptyState } from "@/components/ui/States";
import { formatInt, formatPercent, formatScore } from "@/lib/format";

export interface ActCoverage {
  title: string;
  chunks: number;
}

interface NoHitsProps {
  query: string;
  abstainScore: number;
  /** Share of benchmark questions whose right provision was in the top five, read from metrics_law.json. */
  recallAt5: number;
  acts: readonly ActCoverage[];
}

/**
 * What an empty result does and does not mean. The search matches words, so "no confident match"
 * is a statement about this corpus and this query, never that no law applies. The benchmark recall
 * is shown so the reader can see how often a relevant provision is missed.
 */
export function NoHits({ query, abstainScore, recallAt5, acts }: NoHitsProps) {
  return (
    <EmptyState title={`No confident match in the corpus for "${query}"`}>
      <div className="space-y-3">
        <p>
          No passage scored above <span className="num">{formatScore(abstainScore, 2)}</span> and none matched on
          one distinctive word, so the search abstains instead of guessing. A weak keyword overlap is never passed off
          as an answer. A short query still gets one when a single word clearly points at a provision.
        </p>
        <p>
          This does not mean that no law applies. The search matches words, so a provision written in other words can
          be missed. On the project&rsquo;s own benchmark questions the right provision was in the top five for{" "}
          <span className="num">{formatPercent(recallAt5)}</span> of questions and missed for the rest.
        </p>
        <p>
          The corpus covers the <span className="num">{formatInt(acts.length)}</span> Acts and regulations below, and
          nothing else. Case law, other statutes and regulator guidance are not searched.
        </p>
        <p>
          Try rephrasing. Name the conduct in the words a statute uses (&ldquo;false representation&rdquo; rather than
          &ldquo;lying&rdquo;, &ldquo;insurer&rdquo; rather than &ldquo;the company&rdquo;), or use fewer, more
          distinctive words.
        </p>
      </div>
      <ul aria-label="Acts and regulations in the corpus" className="mt-5 border-t border-rule-strong">
        {acts.map((act) => (
          <li key={act.title} className="flex items-baseline justify-between gap-4 border-b border-rule py-2">
            <span className="text-ink">{act.title}</span>
            <span className="shrink-0 text-xs text-ink-3">
              <span className="num">{formatInt(act.chunks)}</span> {act.chunks === 1 ? "passage" : "passages"}
            </span>
          </li>
        ))}
      </ul>
    </EmptyState>
  );
}
