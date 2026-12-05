import { formatInt, formatPercent, humanise } from "@/lib/format";
import {
  INTENSITY_LEGEND,
  actionLabel,
  intensityStep,
  type ConfusionRow,
  type IntensityStep,
} from "@/lib/evals/metric-rules";

/**
 * Cell fill is the share of the cell's row (one ground-truth label), in five steps of the data
 * colour. The count and the share are printed in every cell, so the fill is a second reading and
 * never the only one. Text flips to the paper colour on the darkest step to keep its contrast.
 */
const FILL: Record<IntensityStep, string> = {
  0: "text-ink-3",
  1: "bg-data/10 text-ink",
  2: "bg-data/25 text-ink",
  3: "bg-data/45 text-ink",
  4: "bg-data text-paper",
};

const SWATCH: Record<IntensityStep, string> = {
  0: "bg-raised",
  1: "bg-data/10",
  2: "bg-data/25",
  3: "bg-data/45",
  4: "bg-data",
};

interface ConfusionMatrixProps {
  actions: readonly string[];
  rows: readonly ConfusionRow[];
  /** Accessible name of the table. */
  label: string;
}

function MatrixRow({ row }: { row: ConfusionRow }) {
  return (
    <tr>
      <th scope="row" className="font-medium text-ink">
        {humanise(row.truth)}
      </th>
      {row.cells.map((cell) => (
        <td key={cell.action} className={`border-s border-rule ${FILL[intensityStep(cell.rowShare)]}`}>
          <span className="num block text-end text-base font-medium">{formatInt(cell.count)}</span>
          <span className="num block text-end text-xs">{formatPercent(cell.rowShare, 0)}</span>
        </td>
      ))}
      <td className="num is-num border-s border-rule-strong align-middle text-ink">{formatInt(row.total)}</td>
    </tr>
  );
}

function Legend() {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-2">
      <span>Fill is the cell&apos;s share of its row:</span>
      {INTENSITY_LEGEND.map(({ step, label }) => (
        <span key={step} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`inline-block h-3.5 w-5 border border-rule-strong ${SWATCH[step]}`} />
          {label}
        </span>
      ))}
    </div>
  );
}

export function ConfusionMatrix({ actions, rows, label }: ConfusionMatrixProps) {
  return (
    <div>
      <div className="overflow-x-auto" role="region" tabIndex={0} aria-label={`${label}. Scrolls sideways on narrow screens.`}>
        <table className="ledger min-w-[36rem]">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="align-bottom">
                Ground truth in the simulator
              </th>
              <th scope="colgroup" colSpan={actions.length} className="text-center">
                Recommended action
              </th>
              <th scope="col" rowSpan={2} className="is-num align-bottom">
                Cases
              </th>
            </tr>
            <tr>
              {actions.map((action) => (
                <th key={action} scope="col" className="is-num">
                  {actionLabel(action)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <MatrixRow key={row.truth} row={row} />
            ))}
          </tbody>
        </table>
      </div>
      <Legend />
    </div>
  );
}
