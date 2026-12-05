import type { ModelMetrics } from "@/lib/contracts";
import { prAucHeadline } from "@/lib/evals/headlines";
import { maxRecallAt, modelLabel, reviewBudgets } from "@/lib/evals/metric-rules";
import { formatPercent } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";
import { ScoreValue } from "./Share";

type Score = ModelMetrics["models"][number];
type Point = Score["top"][number];

const MODEL_NOTES: Record<string, string> = {
  rules: "The 13 scenario rules",
  anomaly: "Isolation forest, trained without labels",
  lightgbm: "Gradient boosting, supervised",
};

const bold = (isBest: boolean) => (isBest ? "font-semibold text-ink" : "text-ink-2");

function budgetCells(model: Score, budgets: readonly number[], best: Record<number, Point>) {
  return budgets.flatMap((budget) => {
    const point = model.top.find((item) => item.topPct === budget);
    const top = best[budget];
    if (!point) return [0, 1, 2].map((slot) => <td key={`${budget}-${slot}`} className="is-num text-ink-3">n/a</td>);
    return [
      <td key={`${budget}-p`} className={`num is-num ${bold(point.precision === top.precision)}`}>
        {formatPercent(point.precision)}
      </td>,
      <td key={`${budget}-r`} className={`num is-num ${bold(point.recall === top.recall)}`}>
        {formatPercent(point.recall)}
      </td>,
      <td key={`${budget}-l`} className={`num is-num ${bold(point.lift === top.lift)}`}>
        {point.lift.toFixed(1)}x
      </td>,
    ];
  });
}

/** The best value of each measure at each review budget, to set it in bold. */
function bestAtBudgets(models: ModelMetrics["models"], budgets: readonly number[]): Record<number, Point> {
  const result: Record<number, Point> = {};
  budgets.forEach((budget) => {
    const points = models.flatMap((model) => model.top.filter((item) => item.topPct === budget));
    result[budget] = {
      topPct: budget,
      precision: Math.max(...points.map((p) => p.precision)),
      recall: Math.max(...points.map((p) => p.recall)),
      lift: Math.max(...points.map((p) => p.lift)),
    };
  });
  return result;
}

function ModelRow({ model, budgets, best, topPr, topRoc, baseRate }: {
  model: Score;
  budgets: readonly number[];
  best: Record<number, Point>;
  topPr: number;
  topRoc: number;
  baseRate: number;
}) {
  return (
    <tr>
      <th scope="row" className="whitespace-normal font-medium text-ink">
        {modelLabel(model.name)}
        {MODEL_NOTES[model.name] ? <span className="block text-sm font-normal text-ink-2">{MODEL_NOTES[model.name]}</span> : null}
      </th>
      <td className={`is-num ${model.prAuc === topPr ? "font-semibold" : ""}`}>
        <ScoreValue value={model.prAuc} />
      </td>
      <td className="num is-num text-ink-2">{baseRate > 0 ? `${(model.prAuc / baseRate).toFixed(1)}x` : "n/a"}</td>
      <td className={`is-num ${model.rocAuc === topRoc ? "font-semibold" : ""}`}>
        <ScoreValue value={model.rocAuc} />
      </td>
      {budgetCells(model, budgets, best)}
    </tr>
  );
}

/** PR-AUC and ROC-AUC, then precision, recall and lift when only the top share of claims is reviewed. */
export function ModelTable({ models, baseRate }: { models: ModelMetrics["models"]; baseRate: number }) {
  const budgets = reviewBudgets(models);
  const best = bestAtBudgets(models, budgets);
  const topPr = Math.max(...models.map((model) => model.prAuc));
  const topRoc = Math.max(...models.map((model) => model.rocAuc));
  const cap = budgets.length > 0 ? maxRecallAt(budgets[0], baseRate) : 1;
  return (
    <SubSection
      id={ANCHOR.modelsCompare}
      title="Model comparison"
      lead={prAucHeadline(models, baseRate)}
      note={
        <>
          Best in each column in bold. PR-AUC and ROC-AUC under 0.5 are tagged weak. A random scorer has a PR-AUC equal to the
          base rate, {formatPercent(baseRate)}. Precision and recall at a review budget are not tagged: with this base rate,
          reviewing the top {budgets[0] ?? 1}% of claims can find at most {formatPercent(cap)} of the fraud, so low recall
          there is arithmetic, not failure. Lift is precision divided by the base rate.
        </>
      }
    >
      <TableScroll label="Model comparison on the test split">
        <table className="ledger min-w-[62rem]">
          <caption className="sr-only">PR-AUC, ROC-AUC and top-share precision, recall and lift for each model</caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="align-bottom">Model</th>
              <th scope="col" rowSpan={2} className="is-num align-bottom">PR-AUC</th>
              <th scope="col" rowSpan={2} className="is-num align-bottom">PR-AUC vs base rate</th>
              <th scope="col" rowSpan={2} className="is-num align-bottom">ROC-AUC</th>
              {budgets.map((budget) => (
                <th key={budget} scope="colgroup" colSpan={3} className="border-s border-rule-strong text-center">
                  Top {budget}% reviewed
                </th>
              ))}
            </tr>
            <tr>
              {budgets.flatMap((budget) =>
                ["Precision", "Recall", "Lift"].map((name) => (
                  <th key={`${budget}-${name}`} scope="col" className="is-num">
                    {name}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {models.map((model) => (
              <ModelRow key={model.name} model={model} budgets={budgets} best={best} topPr={topPr} topRoc={topRoc} baseRate={baseRate} />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
