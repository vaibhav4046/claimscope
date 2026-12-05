import type { ModelMetrics } from "@/lib/contracts";
import { holdoutHeadline } from "@/lib/evals/headlines";
import { holdoutModelKeys, modelLabel } from "@/lib/evals/metric-rules";
import { humanise } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";
import { ShareValue } from "./Share";

type Row = ModelMetrics["holdout"][number];

function HoldoutRow({ row, models }: { row: Row; models: readonly string[] }) {
  return (
    <tr>
      <th scope="row" className="whitespace-normal font-medium text-ink">
        {humanise(row.typology)}
      </th>
      {models.map((model) => (
        <td key={model} className="is-num">
          {row.recall[model] === undefined ? <span className="text-ink-3">n/a</span> : <ShareValue value={row.recall[model]} />}
        </td>
      ))}
      <td className="is-num">
        <ShareValue value={row.flaggedShare} />
      </td>
    </tr>
  );
}

/** Recall on a fraud pattern the model never saw in training, one row per pattern. */
export function HoldoutTable({ rows }: { rows: ModelMetrics["holdout"] }) {
  const models = holdoutModelKeys(rows);
  const headlineModel = models.includes("hybrid") ? "hybrid" : (models[models.length - 1] ?? "hybrid");
  return (
    <SubSection
      id={ANCHOR.modelsHoldout}
      title="Hold one pattern out"
      lead={holdoutHeadline(rows, headlineModel)}
      note="Each row retrains the models with that fraud pattern removed from the training data, then scores a test split that still contains it. It asks whether the stack finds a pattern it was never shown. Flagged share is the share of that pattern's test claims that were flagged."
    >
      <TableScroll label="Recall on a held-out fraud pattern, by model">
        <table className="ledger min-w-[40rem]">
          <caption className="sr-only">Recall of each model on a fraud pattern held out of training</caption>
          <thead>
            <tr>
              <th scope="col">Held-out pattern</th>
              {models.map((model) => (
                <th key={model} scope="col" className="is-num whitespace-normal">
                  {modelLabel(model)} recall
                </th>
              ))}
              <th scope="col" className="is-num whitespace-normal">
                Flagged share
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <HoldoutRow key={row.typology} row={row} models={models} />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
