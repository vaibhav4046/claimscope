import { Icon } from "@/components/ui/Icon";
import type { ScreenResult } from "@/lib/contracts";
import { scoreText, thresholdText } from "./score-text";

type Decision = ScreenResult["decision"];

const WORDS: Record<Decision, string> = { clear: "Clear", review: "Review", hit: "Hit" };

/** Shape, border style and icon differ per decision, so the state never rests on colour alone. */
function Stamp({ decision }: { decision: Decision }) {
  const frame = "flex h-16 w-16 shrink-0 items-center justify-center border-2";
  if (decision === "hit") {
    return (
      <span className={`${frame} border-signal bg-signal text-paper`}>
        <Icon name="alert" size={32} />
      </span>
    );
  }
  if (decision === "review") {
    return (
      <span className={`${frame} border-dashed border-ink text-ink`}>
        <Icon name="search" size={30} />
      </span>
    );
  }
  return (
    <span className={`${frame} border-ok bg-ok-wash text-ok`}>
      <Icon name="check" size={32} />
    </span>
  );
}

function statement({ decision, thresholds }: ScreenResult): { headline: string; meaning: string } {
  const review = thresholdText(thresholds.review);
  const hit = thresholdText(thresholds.hit);
  if (decision === "hit") {
    return {
      headline: "Close match. Hold the payment until a person has checked it.",
      meaning: `The best match scored ${hit} or more. That is a strong name match, not a confirmed identity: compare the entry details below and the source list before anyone acts.`,
    };
  }
  if (decision === "review") {
    return {
      headline: "Possible match. A person should compare the details before paying.",
      meaning: `The best match scored from ${review} up to ${hit}: similar enough to look at, not close enough to call a hit. Check the birth year, country and entry details below.`,
    };
  }
  return {
    headline: "Nothing close enough to review.",
    meaning: `No entry on either list scored ${review} or more against this name. Clear is not a certificate: it means nothing on the lists resembles the name closely enough to flag.`,
  };
}

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

/**
 * The score on a 0 to 1 scale with the two thresholds drawn as zone edges. The legend spells the
 * zones out in words, so the drawing is a second view of the same facts and is hidden from speech.
 */
function ScoreGauge({ score, review, hit }: { score: number; review: number; hit: number }) {
  return (
    <div className="mt-7">
      <div aria-hidden="true">
        <div className="relative h-3">
          <div className="absolute inset-0 flex">
            <span className="bg-paper-2" style={{ width: percent(review) }} />
            <span className="border-l border-rule-strong bg-data-wash" style={{ width: percent(hit - review) }} />
            <span className="flex-1 border-l border-rule-strong bg-signal-wash" />
          </div>
          <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 bg-ink" style={{ left: percent(score) }} />
        </div>
        <div className="num relative mt-2 h-4 text-xs text-ink-3">
          <span className="absolute left-0">0</span>
          <span className="absolute -translate-x-1/2" style={{ left: percent(review) }}>
            {thresholdText(review)}
          </span>
          <span className="absolute -translate-x-1/2" style={{ left: percent(hit) }}>
            {thresholdText(hit)}
          </span>
          <span className="absolute right-0">1</span>
        </div>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink-2">
        <li>Clear: below {thresholdText(review)}</li>
        <li>
          Review: {thresholdText(review)} up to {thresholdText(hit)}
        </li>
        <li>Hit: {thresholdText(hit)} and above</li>
        <li>The dark bar marks the top score</li>
      </ul>
    </div>
  );
}

/** The decision as a statement first, then the number and the scale it sits on. */
export function DecisionPanel({ result }: { result: ScreenResult }) {
  const { headline, meaning } = statement(result);
  return (
    <section
      aria-labelledby="screen-decision"
      data-testid="screen-decision"
      data-decision={result.decision}
      className="border-t border-ink pt-4"
    >
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <Stamp decision={result.decision} />
        <div className="min-w-0">
          <p className="label">Decision</p>
          <h3 id="screen-decision" className="font-serif text-3xl leading-none text-ink">
            {WORDS[result.decision]}
          </h3>
          <p className="mt-2 max-w-[56ch] text-md text-ink">{headline}</p>
          <p className="mt-1 max-w-[62ch] text-sm text-ink-2">{meaning}</p>
        </div>
        <div className="sm:text-end">
          <p className="label">Top score</p>
          <p className="num mt-1 text-3xl leading-none text-ink" data-testid="screen-top-score">
            {scoreText(result.topScore)}
          </p>
        </div>
      </div>
      <ScoreGauge score={result.topScore} review={result.thresholds.review} hit={result.thresholds.hit} />
    </section>
  );
}
