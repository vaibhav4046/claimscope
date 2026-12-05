import { EmptyState, ErrorPanel, Skeleton } from "@/components/ui/States";
import { HitList } from "./HitList";
import type { ResultCount } from "./law-input";
import type { LawPhase } from "./useLawSearch";
import { type ActCoverage, NoHits } from "./NoHits";

interface LawResultsProps {
  phase: LawPhase;
  abstainScore: number;
  recallAt5: number;
  acts: readonly ActCoverage[];
  onRetry: (query: string, count: ResultCount) => void;
}

function LoadingRows() {
  return (
    <div className="border-t border-ink pt-3">
      <p className="sr-only">Searching the statute corpus.</p>
      <Skeleton className="h-6 w-2/3 max-w-md" />
      <div className="mt-6 space-y-6">
        {[0, 1, 2].map((row) => (
          <div key={row} className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-16 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ResultsBody({ phase, abstainScore, recallAt5, acts, onRetry }: LawResultsProps) {
  if (phase.status === "loading") return <LoadingRows />;
  if (phase.status === "failed") {
    return (
      <ErrorPanel
        title="The search did not run"
        action={
          <button type="button" className="btn" onClick={() => onRetry(phase.query, phase.count)}>
            Try again
          </button>
        }
      >
        {phase.message}
      </ErrorPanel>
    );
  }
  if (phase.status === "done") {
    return phase.hits.length > 0 ? (
      <HitList query={phase.query} hits={phase.hits} />
    ) : (
      <NoHits query={phase.query} abstainScore={abstainScore} recallAt5={recallAt5} acts={acts} />
    );
  }
  return (
    <EmptyState title="Search the statute corpus">
      Type the conduct you are looking at, or choose an example. Results are passages of statute ranked by keyword
      score, each linked to its source. Nothing is written for you.
    </EmptyState>
  );
}

/** Always in the page, so assistive technology is already listening when the answer arrives. */
export function LawResults(props: LawResultsProps) {
  return (
    <div aria-live="polite" aria-busy={props.phase.status === "loading"} data-testid="law-results" className="mt-10">
      <div key={props.phase.status} className="enter">
        <ResultsBody {...props} />
      </div>
    </div>
  );
}
