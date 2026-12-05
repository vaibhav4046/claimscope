import Link from "next/link";
import { DecisionPanel } from "@/components/screen/DecisionPanel";
import { ExternalLink } from "@/components/screen/ExternalLink";
import { scoreText } from "@/components/screen/score-text";
import type { ScreenMatch, ScreenResult } from "@/lib/contracts";
import { humanise } from "@/lib/format";

const MAX_ROWS = 5;

function agreement(state: boolean | null): string {
  if (state === null) return "Not compared";
  return state ? "Matches" : "Differs";
}

function MatchTable({ matches }: { matches: readonly ScreenMatch[] }) {
  const shown = matches.slice(0, MAX_ROWS);
  return (
    <div role="region" aria-label="Closest sanctions list entries" tabIndex={0} className="mt-8 overflow-x-auto">
      <table className="ledger min-w-[40rem]">
        <caption className="sr-only">Closest sanctions list entries to the claimant, best first</caption>
        <thead>
          <tr>
            <th scope="col">Entry</th>
            <th scope="col">List</th>
            <th scope="col" className="is-num">
              Score
            </th>
            <th scope="col">Birth year</th>
            <th scope="col">Country</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((match) => (
            <tr key={match.entryId}>
              <td dir="auto" className="[overflow-wrap:anywhere]">
                <span className="font-medium text-ink">{match.matchedName}</span>
                <span className="block text-xs text-ink-3">{humanise(match.matchedKind)}</span>
              </td>
              <td>
                <span className="tag">{match.list}</span>
              </td>
              <td className="is-num num">{scoreText(match.score)}</td>
              <td>{agreement(match.reasons.dobMatch)}</td>
              <td>{agreement(match.reasons.countryMatch)}</td>
              <td>
                <ExternalLink href={match.sourceUrl}>{match.list === "UK" ? "UK list" : "OFAC record"}</ExternalLink>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The claimant's name and birth year screened against the UK and OFAC sanctions lists. A clear
 * result is not a certificate and a hit is not an identity: the panel says so in its own words.
 */
export function ScreeningSection({ result }: { result: ScreenResult }) {
  return (
    <div className="[&>section]:border-t-0 [&>section]:pt-0">
      <DecisionPanel result={result} />
      {result.matches.length > 0 ? <MatchTable matches={result.matches} /> : null}
      <p className="mt-6 text-sm text-ink-2">
        To try another name, open the{" "}
        <Link href="/screen" className="font-medium text-data underline underline-offset-2">
          screening workbench
        </Link>
        .
      </p>
    </div>
  );
}
