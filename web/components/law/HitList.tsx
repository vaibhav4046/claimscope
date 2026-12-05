import { ExternalLink } from "@/components/screen/ExternalLink";
import type { LawHit } from "@/lib/contracts";
import { formatScore, plural } from "@/lib/format";
import { highlightSnippet } from "./highlight";

/** Statute wording in the serif, with the words that matched the search marked in the data tint. */
function Snippet({ hit }: { hit: LawHit }) {
  return (
    <p className="doc-text mt-2">
      {highlightSnippet(hit.snippet, hit.matchedTerms).map((segment, index) =>
        segment.match ? (
          <mark key={index} className="bg-data-wash px-0.5 text-ink">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </p>
  );
}

function HitRow({ hit, rank }: { hit: LawHit; rank: number }) {
  return (
    <li data-testid="law-hit" className="grid grid-cols-[2rem_minmax(0,1fr)_auto] gap-x-4 border-b border-rule py-5">
      <span className="num pt-0.5 text-sm text-ink-3">{String(rank).padStart(2, "0")}</span>
      <div className="min-w-0">
        <p className="[overflow-wrap:anywhere]">
          <ExternalLink href={hit.url} className="font-medium">
            {hit.citation}
          </ExternalLink>
        </p>
        <p className="mt-0.5 font-serif text-lg leading-snug text-ink">{hit.heading}</p>
        <Snippet hit={hit} />
      </div>
      <div className="text-end">
        <p className="label">Score</p>
        <p className="num mt-0.5 text-lg text-ink">{formatScore(hit.score, 2)}</p>
      </div>
    </li>
  );
}

/** Ruled list of passages, best first. BM25 scores only compare within one search, and the heading says so. */
export function HitList({ query, hits }: { query: string; hits: readonly LawHit[] }) {
  return (
    <section aria-labelledby="law-results-heading">
      <div className="border-t border-ink pt-3">
        <h3 id="law-results-heading" className="section-title [overflow-wrap:anywhere]">
          {plural(hits.length, "passage")} for &ldquo;{query}&rdquo;
        </h3>
        <p className="mt-1.5 max-w-[70ch] text-xs text-ink-3">
          Ranked by BM25 keyword score, best first. Scores compare results within this search only, not across searches.
        </p>
      </div>
      <ol className="mt-2">
        {hits.map((hit, index) => (
          <HitRow key={hit.chunkId} hit={hit} rank={index + 1} />
        ))}
      </ol>
    </section>
  );
}
