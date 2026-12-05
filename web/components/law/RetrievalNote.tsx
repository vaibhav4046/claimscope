import Link from "next/link";
import type { LawMetrics } from "@/lib/contracts";
import { formatInt, formatPercent, formatScore } from "@/lib/format";

/** The question mix as words, taken from the metrics so it cannot drift from the evaluation. */
function questionMix(byKind: LawMetrics["eval"]["byKind"]): string {
  return byKind.map((group) => `${formatInt(group.n)} ${group.kind}`).join(", ");
}

/** How the search works and, plainly, how often it ranks the right passage where it should. */
export function RetrievalNote({ metrics }: { metrics: LawMetrics }) {
  const { eval: result } = metrics;
  return (
    <>
      <section aria-labelledby="law-how">
        <h3 id="law-how" className="border-t border-ink pt-3 font-serif text-lg text-ink">
          How the search works
        </h3>
        <p className="mt-2 max-w-[62ch] text-sm text-ink-2">
          Your words and the statute text are both reduced to word stems, then ranked with BM25, a keyword score that
          rewards rare words and short passages. There is no AI writing in this path: every result is a passage of an
          Act, quoted as published, with the matched words marked.
        </p>
      </section>
      <section aria-labelledby="law-quality" data-testid="law-retrieval-note">
        <h3 id="law-quality" className="border-t border-ink pt-3 font-serif text-lg text-ink">
          How well it ranks
        </h3>
        <p className="mt-2 max-w-[62ch] text-sm text-ink-2">
          Tested on <span className="num">{formatInt(result.questions)}</span> fixed questions (
          {questionMix(result.byKind)}). The right passage came first for{" "}
          <span className="num">{formatPercent(result.recallAt1, 1)}</span> of them, in the top 3 for{" "}
          <span className="num">{formatPercent(result.recallAt3, 1)}</span> and in the top 5 for{" "}
          <span className="num">{formatPercent(result.recallAt5, 1)}</span>. Mean reciprocal rank is{" "}
          <span className="num">{formatScore(result.mrr, 2)}</span>.
        </p>
        <p className="mt-3 max-w-[62ch] text-sm text-ink-2">
          So read past the first result, and treat a miss as &ldquo;the keywords did not line up&rdquo;, not as
          &ldquo;the law is silent&rdquo;. Ranking is measured before the abstain cutoff, on a benchmark rather than on
          every phrasing an investigator might use. <Link href="/evals">See the Evals sheet</Link> for the full
          scorecard.
        </p>
      </section>
    </>
  );
}
