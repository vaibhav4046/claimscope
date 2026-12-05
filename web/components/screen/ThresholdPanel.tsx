import Link from "next/link";
import type { ReactNode } from "react";
import type { AmlMetrics } from "@/lib/contracts";
import { formatInt, formatPercent, formatScore } from "@/lib/format";
import { thresholdText } from "./score-text";

function Heading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h3 id={id} className="border-t border-ink pt-3 font-serif text-lg text-ink">
      {children}
    </h3>
  );
}

function ThresholdRow({ value, word, children }: { value: number; word: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 border-b border-rule py-3">
      <dt>
        <span className="num block text-2xl leading-none text-ink">{thresholdText(value)}</span>
        <span className="label mt-1 block">{word}</span>
      </dt>
      <dd className="text-sm text-ink-2">{children}</dd>
    </div>
  );
}

function Thresholds({ thresholds }: { thresholds: AmlMetrics["thresholds"] }) {
  return (
    <section aria-labelledby="screen-thresholds">
      <Heading id="screen-thresholds">What the two thresholds do</Heading>
      <dl className="mt-2">
        <ThresholdRow value={thresholds.review} word="Review">
          From this score a name is listed for a person to look at. Below it, nothing is shown and the decision is
          clear.
        </ThresholdRow>
        <ThresholdRow value={thresholds.hit} word="Hit">
          From this score the match is close: hold the payment until a person has checked the entry against the source
          list.
        </ThresholdRow>
      </dl>
      <p className="mt-3 max-w-[62ch] text-sm text-ink-2">
        Common names collide: many unrelated people share one. A birth year or country that disagrees with the entry
        lowers the score, and one that agrees raises it. So a very common name with a mismatched birth year or country
        should land in review at worst, not hit, because name collisions are expected. If you enter neither, a
        near-exact name can still reach hit, so add them whenever the claim records them.
      </p>
    </section>
  );
}

function ComparisonRow({ label, ours, baseline }: { label: string; ours: number; baseline: number }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="num is-num">{formatPercent(ours, 1)}</td>
      <td className="num is-num text-ink-2">{formatPercent(baseline, 1)}</td>
    </tr>
  );
}

function Benchmark({ metrics }: { metrics: AmlMetrics }) {
  const { benchmark, latencyMs } = metrics;
  return (
    <section aria-labelledby="screen-benchmark">
      <Heading id="screen-benchmark">How well the matcher does</Heading>
      <p className="mt-2 max-w-[62ch] text-sm text-ink-2">
        Measured offline on <span className="num">{formatInt(benchmark.positives)}</span> altered list names (typos,
        swapped or dropped words, initials, transliterations, aliases) and{" "}
        <span className="num">{formatInt(benchmark.negatives)}</span> names that should not match: synthetic names and
        very common names with a disagreeing birth year or country.
      </p>
      <table className="ledger mt-3">
        <caption className="sr-only">Precision, recall and F1 of this matcher against the rapidfuzz baseline</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col" className="is-num">
              This matcher
            </th>
            <th scope="col" className="is-num">
              rapidfuzz
            </th>
          </tr>
        </thead>
        <tbody>
          <ComparisonRow
            label="Precision"
            ours={benchmark.precision}
            baseline={benchmark.baselineRapidfuzz.precision}
          />
          <ComparisonRow label="Recall" ours={benchmark.recall} baseline={benchmark.baselineRapidfuzz.recall} />
          <ComparisonRow label="F1" ours={benchmark.f1} baseline={benchmark.baselineRapidfuzz.f1} />
        </tbody>
      </table>
      <p className="mt-2 max-w-[62ch] text-xs text-ink-3">
        Recall is the share of altered list names flagged as review or hit. The rapidfuzz baseline is plain fuzzy string
        matching with one threshold and no birth year or country, run on the same names.
      </p>
      <p className="mt-3 max-w-[62ch] text-sm text-ink-2">
        Hard negatives are common names held by three or more list entries, paired with a birth year or country that
        disagrees. Of <span className="num">{formatInt(benchmark.hardNegatives.n)}</span>,{" "}
        <span className="num">{formatPercent(benchmark.hardNegatives.falsePositiveRate, 1)}</span> reached hit. Review
        is the intended outcome for a collision, so it is not counted as a false alarm.
      </p>
      <p className="mt-3 text-sm text-ink-2">
        Speed: median <span className="num">{formatScore(latencyMs.p50, 2)}</span> ms, 95th percentile{" "}
        <span className="num">{formatScore(latencyMs.p95, 2)}</span> ms per name (the TypeScript matcher in Node).
      </p>
    </section>
  );
}

function Limits() {
  return (
    <section aria-labelledby="screen-limits">
      <Heading id="screen-limits">What this is, and is not</Heading>
      <p className="mt-2 max-w-[62ch] text-sm text-ink-2">
        A screening aid, not legal advice or a compliance determination. A person decides what happens to a payment. The
        lists are public data, and a clear result does not prove a payee is unlisted. Licences and the date each list
        was fetched are on the <Link href="/method">Method sheet</Link>.
      </p>
    </section>
  );
}

/** The margin of the Screen sheet. Server-rendered, so the benchmark numbers never reach the client as code. */
export function ThresholdPanel({ metrics }: { metrics: AmlMetrics }) {
  return (
    <>
      <Thresholds thresholds={metrics.thresholds} />
      <Benchmark metrics={metrics} />
      <Limits />
    </>
  );
}
