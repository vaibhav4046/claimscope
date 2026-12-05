import type { ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import type { SanctionList, ScreenMatch, ScreenResult } from "@/lib/contracts";
import { formatDate, humanise, plural } from "@/lib/format";
import { ExternalLink } from "./ExternalLink";
import { scoreText } from "./score-text";

const KIND_LABEL: Record<ScreenMatch["matchedKind"], string> = {
  primary: "Primary name",
  alias: "Alias",
  weak_alias: "Weak alias",
  original_script: "Original script",
};

/** The UK link is the whole list file (no per-entry page exists), the OFAC link is the entry page. */
const SOURCE_LABEL: Record<SanctionList, string> = { UK: "UK Sanctions List", OFAC: "OFAC record" };

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

function ScoreBar({ score, thresholds }: { score: number; thresholds: ScreenResult["thresholds"] }) {
  const isHit = score >= thresholds.hit;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className={`tag ${isHit ? "border-signal text-signal-ink" : ""}`}>
          {isHit ? "Hit level" : "Review level"}
        </span>
        <span className="num text-xl font-medium text-ink">{scoreText(score)}</span>
      </div>
      <div aria-hidden="true" className="relative mt-2 h-2 bg-paper-2">
        <span
          className={`absolute inset-y-0 left-0 ${isHit ? "bg-signal" : "bg-data"}`}
          style={{ width: percent(score) }}
        />
        <span className="absolute -inset-y-0.5 w-px bg-ink-3" style={{ left: percent(thresholds.review) }} />
        <span className="absolute -inset-y-0.5 w-px bg-ink-3" style={{ left: percent(thresholds.hit) }} />
      </div>
    </div>
  );
}

/** Text and icon carry the state. Null is neutral: nothing was compared, so nothing moved the score. */
function Agreement({ state }: { state: boolean | null }) {
  if (state === null) return <span className="text-ink-3">Not compared</span>;
  return (
    <span className="inline-flex items-center gap-1 font-medium">
      <Icon name={state ? "check" : "close"} size={14} />
      {state ? "Matches" : "Differs"}
    </span>
  );
}

function Item({ term, children, className = "" }: { term: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="label">{term}</dt>
      <dd className="mt-0.5 text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Breakdown({ match }: { match: ScreenMatch }) {
  const { reasons } = match;
  return (
    <div>
      <p className="label mb-2">Score breakdown</p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
        <Item term="Name similarity">
          <span className="num">{scoreText(reasons.nameScore)}</span>
        </Item>
        <Item term="Birth year">
          <Agreement state={reasons.dobMatch} />
        </Item>
        <Item term="Country">
          <Agreement state={reasons.countryMatch} />
        </Item>
        <Item term="Entry type">{humanise(match.type)}</Item>
        <Item term="Programmes" className="col-span-2">
          {match.programs.length > 0 ? match.programs.join(", ") : "None recorded"}
        </Item>
        <Item term="Designated">{match.designatedOn ? formatDate(match.designatedOn) : "Date not recorded"}</Item>
        <Item term="Source">
          <ExternalLink href={match.sourceUrl}>{SOURCE_LABEL[match.list]}</ExternalLink>
        </Item>
      </dl>
    </div>
  );
}

function MatchRow({
  match,
  rank,
  thresholds,
}: {
  match: ScreenMatch;
  rank: number;
  thresholds: ScreenResult["thresholds"];
}) {
  return (
    <li
      data-testid="screen-match"
      className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-4 gap-y-3 border-b border-rule py-5 md:grid-cols-[2rem_minmax(0,1fr)_13rem]"
    >
      <span className="num pt-1 text-sm text-ink-3">{String(rank).padStart(2, "0")}</span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span dir="auto" className="text-md font-medium text-ink [overflow-wrap:anywhere]">
            {match.matchedName}
          </span>
          <span className="tag">{match.list}</span>
          <span className="tag">{KIND_LABEL[match.matchedKind]}</span>
        </p>
        {match.matchedKind !== "primary" ? (
          <p className="mt-0.5 text-xs text-ink-3">
            Listed under{" "}
            <span dir="auto" className="text-ink-2">
              {match.primaryName}
            </span>
          </p>
        ) : null}
      </div>
      <div className="col-start-2 md:col-start-3 md:row-start-1">
        <ScoreBar score={match.score} thresholds={thresholds} />
      </div>
      <div className="col-start-2 md:col-span-2">
        <Breakdown match={match} />
      </div>
    </li>
  );
}

/** Ranked matches as a ruled list, best first. The contract caps the list at ten. */
export function MatchList({ result }: { result: ScreenResult }) {
  return (
    <section aria-labelledby="screen-matches" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-ink pt-3">
        <h3 id="screen-matches" className="section-title">
          Ranked matches
        </h3>
        <p className="text-sm text-ink-2">
          {plural(result.matches.length, "match", "matches")} at or above review, best first
        </p>
      </div>
      <p className="mt-1.5 max-w-[70ch] text-xs text-ink-3">
        For birth year and country, Matches raises the score and Differs lowers it. Not compared means you left it
        blank, or the entry gives none.
      </p>
      <ol className="mt-2">
        {result.matches.map((match, index) => (
          <MatchRow key={match.entryId} match={match} rank={index + 1} thresholds={result.thresholds} />
        ))}
      </ol>
    </section>
  );
}
