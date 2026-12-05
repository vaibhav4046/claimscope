import { BarRows } from "@/components/charts/BarRows";
import { ChartFrame } from "@/components/charts/ChartFrame";
import { Provenance } from "@/components/ui/Provenance";
import { Stat, StatList } from "@/components/ui/Stat";
import type { LawMetrics } from "@/lib/contracts";
import { lawHeadline, lawKindHeadline } from "@/lib/evals/headlines";
import { isWeakShare } from "@/lib/evals/metric-rules";
import { formatInt, formatPercent, formatScore, humanise, plural } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { EvalSection, SubSection, TableScroll } from "./EvalSection";
import { ScoreValue, ShareValue, SourceLine, WeakTag } from "./Share";

type Evaluation = LawMetrics["eval"];

function RetrievalTable({ evaluation }: { evaluation: Evaluation }) {
  const rows: { label: string; meaning: string; value: number; kind: "share" | "score" }[] = [
    { label: "Recall at 1", meaning: "The right provision is the top result.", value: evaluation.recallAt1, kind: "share" },
    { label: "Recall at 3", meaning: "The right provision is in the top three.", value: evaluation.recallAt3, kind: "share" },
    { label: "Recall at 5", meaning: "The right provision is in the top five.", value: evaluation.recallAt5, kind: "share" },
    { label: "Mean reciprocal rank", meaning: "Average of 1 divided by the rank of the right provision. 1.000 means it is always first.", value: evaluation.mrr, kind: "score" },
  ];
  return (
    <TableScroll label="Statute retrieval measures">
      <table className="ledger min-w-[30rem]">
        <caption className="sr-only">Recall at 1, 3 and 5 and mean reciprocal rank of statute search</caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col" className="is-num">Value</th>
            <th scope="col">What it measures</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="font-medium text-ink">{row.label}</th>
              <td className="is-num">{row.kind === "share" ? <ShareValue value={row.value} /> : <ScoreValue value={row.value} />}</td>
              <td className="text-ink-2">{row.meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function Retrieval({ evaluation }: { evaluation: Evaluation }) {
  return (
    <SubSection
      id={ANCHOR.lawRetrieval}
      title="Retrieval"
      lead={lawHeadline(evaluation)}
      note={`Recall counts the ${formatInt(evaluation.questions)} answerable questions, each with a known right provision. Shares under 0.5 are tagged weak, including recall at 1: ranking the right provision first is the harder test.`}
    >
      <RetrievalTable evaluation={evaluation} />
    </SubSection>
  );
}

function Kinds({ rows }: { rows: Evaluation["byKind"] }) {
  return (
    <SubSection id={ANCHOR.lawKinds} title="Recall by kind of question">
      <ChartFrame
        title={lawKindHeadline(rows)}
        source={<SourceLine kinds={["real", "model"]}>Statute text from legislation.gov.uk, retrieval benchmark from metrics_law.json.</SourceLine>}
        table={
          <table className="ledger">
            <caption className="sr-only">Recall at five by kind of question</caption>
            <thead>
              <tr>
                <th scope="col">Kind</th>
                <th scope="col" className="is-num">Questions</th>
                <th scope="col" className="is-num">Recall at 5</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.kind}>
                  <th scope="row" className="font-normal">{humanise(row.kind)}</th>
                  <td className="num is-num">{formatInt(row.n)}</td>
                  <td className="num is-num">{formatPercent(row.recallAt5)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <BarRows
          label="Recall at five by kind of question"
          max={1}
          rows={rows.map((row) => ({
            label: (
              <>
                {humanise(row.kind)} {isWeakShare(row.recallAt5) ? <WeakTag /> : null}
              </>
            ),
            note: plural(row.n, "question"),
            value: row.recallAt5,
            display: formatPercent(row.recallAt5),
          }))}
        />
      </ChartFrame>
    </SubSection>
  );
}

function Corpus({ metrics }: { metrics: LawMetrics }) {
  return (
    <aside aria-label="Statute corpus" className="self-start">
      <p className="label mb-3 border-b border-ink pb-2">Corpus</p>
      <StatList>
        <Stat label="Provisions indexed" value={formatInt(metrics.chunks)} unit={`in ${plural(metrics.acts.length, "act")}`} />
        <Stat
          label="Abstain score"
          value={formatScore(metrics.abstainScore, 2)}
          note="Statute search abstains, reporting no confident match in the corpus, when the best passage scores below this BM25 value and no single query word clearly stands out. Short queries that do stand out still answer. Abstaining is not a finding that no law applies."
        />
      </StatList>
      <p className="label mt-5">Provisions per act</p>
      <ul aria-label="Provisions per act" className="mt-2 space-y-1.5 text-sm">
        {metrics.acts.map((act) => (
          <li key={act.actId} className="flex items-baseline justify-between gap-3 border-b border-rule pb-1.5">
            <span className="text-ink">{act.title}</span>
            <span className="num shrink-0 text-ink-2">{formatInt(act.chunks)}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** Statute retrieval metrics: recall at 1, 3 and 5, MRR, recall by question kind and the corpus size. */
export function LawSection({ metrics }: { metrics: LawMetrics }) {
  return (
    <EvalSection
      id={ANCHOR.law}
      title="Law retrieval"
      caption="Statute search over UK Acts and regulations, checked with questions that each have a known right provision. It measures whether the search returns that provision, not whether the law applies to a claim."
      aside={
        <>
          <Provenance kind="real" source="legislation.gov.uk, OGL v3" />
          <Provenance kind="model" source="retrieval benchmark" />
        </>
      }
    >
      <div className="grid gap-x-12 gap-y-12 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-12">
          <Retrieval evaluation={metrics.eval} />
          <Kinds rows={metrics.eval.byKind} />
        </div>
        <Corpus metrics={metrics} />
      </div>
    </EvalSection>
  );
}
