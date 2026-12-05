import { BarRows } from "@/components/charts/BarRows";
import { ChartFrame } from "@/components/charts/ChartFrame";
import { Provenance } from "@/components/ui/Provenance";
import { Stat, StatList } from "@/components/ui/Stat";
import type { AmlMetrics } from "@/lib/contracts";
import { amlHeadline, perturbationHeadline } from "@/lib/evals/headlines";
import { deltaPoints, formatDeltaPoints, isWeakShare } from "@/lib/evals/metric-rules";
import { formatInt, formatPercent, formatScore, humanise } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { EvalSection, SubSection, TableScroll } from "./EvalSection";
import { ShareValue, SourceLine, WeakTag } from "./Share";

type Benchmark = AmlMetrics["benchmark"];
type Scores = { precision: number; recall: number; f1: number };

/** What each perturbation does to a real list name, from the benchmark generator. */
const PERTURBATION_NOTES: Record<string, string> = {
  typo: "One or two characters changed in a name part",
  token_swap: "Two name parts swapped",
  dropped_token: "The first or last name part left out",
  dropped_middle: "A middle name part left out",
  initials: "A given name cut to its initial",
  transliteration: "Spelled another way, such as Mohammed and Muhammad",
  alias: "A listed alias used in place of the main name",
  case_punctuation: "Case, punctuation and accents changed; normalisation should erase these",
};

function ScoreRow({ name, note, scores }: { name: string; note: string; scores: Scores }) {
  return (
    <tr>
      <th scope="row" className="whitespace-normal font-medium text-ink">
        {name}
        <span className="block text-sm font-normal text-ink-2">{note}</span>
      </th>
      <td className="is-num"><ShareValue value={scores.precision} /></td>
      <td className="is-num"><ShareValue value={scores.recall} /></td>
      <td className="is-num"><ShareValue value={scores.f1} /></td>
    </tr>
  );
}

const COMPARISON_NOTE =
  "Headline gives the matcher the full input: name plus birth year, country and entity type when supplied. Hard negatives (very common names paired with details that do not match) count as false positives only at the hit threshold, because review is their designed outcome. Strict is the same test set with hard negatives also counted as false positives at review. Name only gives the matcher the query name alone, as the baseline sees it, with the thresholds unchanged, and counts a hard negative as a false positive whenever it is flagged. Only the name-only row is compared with the baseline: the headline row has inputs the baseline never gets.";

const BASELINE_NOTE =
  "The baseline is plain fuzzy name matching: the best of four rapidfuzz scorers and one threshold, picked on the tuning half. It scores every listed name, while the matcher scores a shortlist, and it counts a positive as found even when the entry ranks below tenth. Both choices favour the baseline. Thresholds were tuned on one half of the list entries; these figures are on the other half.";

/** The delta only compares like with like: the name-only run, which has the baseline's input. */
function DeltaRow({ left, base }: { left: Scores; base: Scores }) {
  return (
    <tr>
      <th scope="row" className="whitespace-normal font-medium text-ink">Name only minus baseline</th>
      <td className="num is-num">{formatDeltaPoints(deltaPoints(left.precision, base.precision))}</td>
      <td className="num is-num">{formatDeltaPoints(deltaPoints(left.recall, base.recall))}</td>
      <td className="num is-num">{formatDeltaPoints(deltaPoints(left.f1, base.f1))}</td>
    </tr>
  );
}

function Comparison({ benchmark }: { benchmark: Benchmark }) {
  const base = benchmark.baselineRapidfuzz;
  const { strict, nameOnly } = benchmark;
  return (
    <SubSection
      id={ANCHOR.amlCompare}
      title="Matcher against the baseline"
      lead={amlHeadline(benchmark)}
      note={
        <div className="space-y-2">
          <p>{COMPARISON_NOTE}</p>
          <p>{BASELINE_NOTE}</p>
          {nameOnly === undefined ? (
            <p>This metrics file has no name-only run, so the matcher is not compared with the baseline here.</p>
          ) : null}
        </div>
      }
    >
      <TableScroll label="Matcher and baseline scores">
        <table className="ledger min-w-[32rem]">
          <caption className="sr-only">Precision, recall and F1 of the matcher, scored three ways, and of the rapidfuzz baseline</caption>
          <thead>
            <tr>
              <th scope="col">Method</th>
              <th scope="col" className="is-num">Precision</th>
              <th scope="col" className="is-num">Recall</th>
              <th scope="col" className="is-num">F1</th>
            </tr>
          </thead>
          <tbody>
            <ScoreRow name="Matcher, headline" note="Name plus birth year and country. Hard negatives are false only at hit." scores={benchmark} />
            {strict ? <ScoreRow name="Matcher, strict" note="Same input. Hard negatives are also false at review." scores={strict} /> : null}
            {nameOnly ? <ScoreRow name="Matcher, name only" note="The query name alone. Like for like with the baseline." scores={nameOnly} /> : null}
            <ScoreRow name="rapidfuzz baseline" note="Name similarity only, one scorer and one threshold." scores={base} />
            {nameOnly ? <DeltaRow left={nameOnly} base={base} /> : null}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}

function PerturbationTable({ rows }: { rows: Benchmark["byPerturbation"] }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Recall by perturbation type</caption>
      <thead>
        <tr>
          <th scope="col">Perturbation</th>
          <th scope="col" className="is-num">Names</th>
          <th scope="col" className="is-num">Recall</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.type}>
            <th scope="row" className="font-normal">{humanise(row.type)}</th>
            <td className="num is-num">{formatInt(row.n)}</td>
            <td className="num is-num">{formatPercent(row.recall)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Perturbations({ rows }: { rows: Benchmark["byPerturbation"] }) {
  return (
    <SubSection id={ANCHOR.amlPerturbation} title="Recall by perturbation">
      <ChartFrame
        title={perturbationHeadline(rows)}
        source={
          <SourceLine kinds={["real", "model"]}>
            Perturbed names from the UK and OFAC sanctions lists, metrics_aml.json. Perturbations are generated by the benchmark.
          </SourceLine>
        }
        table={<PerturbationTable rows={rows} />}
      >
        <BarRows
          label="Recall by perturbation type"
          max={1}
          labelWidth="11rem"
          rows={rows.map((row) => ({
            label: (
              <>
                {humanise(row.type)} {isWeakShare(row.recall) ? <WeakTag /> : null}
              </>
            ),
            note: PERTURBATION_NOTES[row.type],
            value: row.recall,
            display: formatPercent(row.recall),
          }))}
        />
      </ChartFrame>
    </SubSection>
  );
}

function Settings({ metrics }: { metrics: AmlMetrics }) {
  const { benchmark, thresholds, latencyMs } = metrics;
  const { hardNegatives } = benchmark;
  const hardSet = `Of ${formatInt(hardNegatives.n)} very common names paired with a birth year or country that does not match.`;
  return (
    <aside aria-label="Screening settings and benchmark size" className="self-start">
      <p className="label mb-3 border-b border-ink pb-2">Settings and size</p>
      <StatList>
        <Stat label="Review threshold" value={formatScore(thresholds.review)} note="A score at or above this goes to a person." />
        <Stat label="Hit threshold" value={formatScore(thresholds.hit)} note="A score at or above this counts as a hit." />
        <Stat
          label="Hard negatives that reached a hit"
          value={formatPercent(hardNegatives.falsePositiveRate)}
          note={`The false-positive rate in the headline score. ${hardSet}`}
        />
        {hardNegatives.alertRateAtReview === undefined ? null : (
          <Stat
            label="Hard negatives that reached review or hit"
            value={formatPercent(hardNegatives.alertRateAtReview)}
            note={`The alert rate. Review is the designed outcome for these, a person compares the entry with the claimant. ${hardSet}`}
          />
        )}
        <Stat label="Latency p50 and p95" value={`${latencyMs.p50.toFixed(1)} / ${latencyMs.p95.toFixed(1)}`} unit="ms per name" />
        <Stat label="Lists screened" value={formatInt(metrics.entries)} unit="entries" note={`${formatInt(metrics.names)} names and aliases.`} />
        <Stat label="Benchmark queries" value={formatInt(benchmark.positives)} unit="positives" note={`${formatInt(benchmark.negatives)} negatives, including the hard ones.`} />
      </StatList>
    </aside>
  );
}

/** AML screening metrics: matcher against a fuzzy baseline on perturbed real list names. */
export function AmlSection({ metrics }: { metrics: AmlMetrics }) {
  return (
    <EvalSection
      id={ANCHOR.aml}
      title="AML screening"
      caption="A benchmark on perturbed real list names. Each positive is a real entry from the UK or OFAC sanctions lists, deliberately misspelled, reordered, shortened or re-spelled. Negatives are invented names and very common names paired with details that do not match. It measures name matching on this construction, not how many payees are sanctioned."
      aside={
        <>
          <Provenance kind="real" source="UK and OFAC lists" />
          <Provenance kind="model" source="benchmark" />
        </>
      }
    >
      <div className="grid gap-x-12 gap-y-12 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-12">
          <Comparison benchmark={metrics.benchmark} />
          <Perturbations rows={metrics.benchmark.byPerturbation} />
        </div>
        <Settings metrics={metrics} />
      </div>
    </EvalSection>
  );
}
