import { EmptyState, ErrorPanel, Skeleton } from "@/components/ui/States";
import type { ScreenRequest, ScreenResult } from "@/lib/contracts";
import { humanise } from "@/lib/format";
import { DecisionPanel } from "./DecisionPanel";
import { MatchList } from "./MatchList";
import { scoreText, thresholdText } from "./score-text";
import type { ScreenPhase } from "./useScreenRun";

/** What was screened, echoed back so a printed or screenshotted result stands on its own. */
function RequestEcho({ request }: { request: ScreenRequest }) {
  const parts = [
    request.dobYear !== undefined ? `born ${request.dobYear}` : "no birth year",
    request.country !== undefined ? `country ${request.country}` : "no country",
    request.type !== undefined ? humanise(request.type).toLowerCase() : "any type",
  ];
  return (
    <p className="mb-4 text-sm text-ink-2">
      Screened <span className="font-medium text-ink [overflow-wrap:anywhere]">{request.name}</span>
      <span className="text-ink-3"> ({parts.join(", ")})</span>
    </p>
  );
}

function NoMatches({ result }: { result: ScreenResult }) {
  const { review } = result.thresholds;
  return (
    <p className="mt-8 max-w-[66ch] border-t border-ink pt-3 text-sm text-ink-2">
      No entry reached the review threshold of <span className="num">{thresholdText(review)}</span>, so no matches are
      listed.{" "}
      {result.topScore > 0 ? (
        <>
          The closest name scored <span className="num">{scoreText(result.topScore)}</span>.
        </>
      ) : (
        "No name on either list was close enough to score."
      )}
    </p>
  );
}

function Outcome({ request, result }: { request: ScreenRequest; result: ScreenResult }) {
  return (
    <div className="enter">
      <RequestEcho request={request} />
      <DecisionPanel result={result} />
      {result.matches.length > 0 ? <MatchList result={result} /> : <NoMatches result={result} />}
    </div>
  );
}

/** Same silhouette as the outcome: a stamp, a statement, then three rows. */
function LoadingRows() {
  return (
    <div className="border-t border-ink pt-4">
      <p className="sr-only">Screening against the UK and OFAC lists.</p>
      <div className="flex gap-6">
        <Skeleton className="h-16 w-16 shrink-0" />
        <div className="flex-1 space-y-2 pt-1">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-full max-w-md" />
          <Skeleton className="h-4 w-4/5 max-w-sm" />
        </div>
      </div>
      <div className="mt-8 space-y-4">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-20 w-full" />
        ))}
      </div>
    </div>
  );
}

function ResultsBody({ phase, onRetry }: { phase: ScreenPhase; onRetry: (request: ScreenRequest) => void }) {
  if (phase.status === "loading") return <LoadingRows />;
  if (phase.status === "done") return <Outcome request={phase.request} result={phase.result} />;
  if (phase.status === "failed") {
    return (
      <ErrorPanel
        title="The screen did not run"
        action={
          <button type="button" className="btn" onClick={() => onRetry(phase.request)}>
            Try again
          </button>
        }
      >
        {phase.message}
      </ErrorPanel>
    );
  }
  return (
    <EmptyState title="Nothing screened yet">
      Enter a payee name and choose Screen name. You get a decision (clear, review or hit), the top score and up to ten
      ranked matches with the evidence behind each score. A recent designation is a quick way to see what a hit looks
      like.
    </EmptyState>
  );
}

/** Always in the page, so assistive technology is already listening when the answer arrives. */
export function ResultsRegion({ phase, onRetry }: { phase: ScreenPhase; onRetry: (request: ScreenRequest) => void }) {
  return (
    <div aria-live="polite" aria-busy={phase.status === "loading"} data-testid="screen-results" className="mt-10">
      <ResultsBody phase={phase} onRetry={onRetry} />
    </div>
  );
}
