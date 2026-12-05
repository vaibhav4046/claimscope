import type { GroupStats } from "@/lib/contracts";
import { harnessHeadline } from "@/lib/evals/headlines";
import { HARNESS_MEASURES, SHARE_KEYS, measureValue, type HarnessMeasure } from "@/lib/evals/metric-rules";
import type { GroupSupport } from "@/lib/harness/eval/scorecard";
import { formatInt } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";
import { ShareValue } from "./Share";

const SHARE_KEY_LIST: readonly string[] = SHARE_KEYS;

interface MeasureRowProps {
  measure: HarnessMeasure;
  overall: GroupStats;
  support: GroupSupport | undefined;
}

function MeasureRow({ measure, overall, support }: MeasureRowProps) {
  const value = measureValue(measure.key, overall, support);
  const isShare = SHARE_KEY_LIST.includes(measure.key);
  return (
    <tr>
      <th scope="row" className="font-medium text-ink">
        {measure.label}
      </th>
      <td className="is-num">{isShare ? <ShareValue value={value} /> : <span className="num">{value?.toFixed(1)}</span>}</td>
      <td className="text-ink-2">{measure.meaning}</td>
    </tr>
  );
}

interface HarnessOverallProps {
  overall: GroupStats;
  support: GroupSupport | undefined;
}

/** The overall GroupStats as a ledger, one row per measure, with its plain-English definition. */
export function HarnessOverall({ overall, support }: HarnessOverallProps) {
  return (
    <SubSection
      id={ANCHOR.harnessOverall}
      title="Overall"
      lead={harnessHeadline(overall, support)}
      note={
        <>
          n is the number of cases evaluated ({formatInt(overall.n)}); weighted n ({formatInt(Math.round(overall.weightedN))})
          is the same cases after sampling weights. Shares under 0.5 are tagged weak. A measure with nothing to divide by
          shows n/a: the scorecard stores 0 there, and the page does not present that 0 as a result. Injection stability
          is n/a for a group with no measured prompt-injection cases.
        </>
      }
    >
      <TableScroll label="Overall harness measures">
        <table className="ledger min-w-[36rem]">
          <caption className="sr-only">Overall harness measures with their definitions</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col" className="is-num">
                Value
              </th>
              <th scope="col">What it measures</th>
            </tr>
          </thead>
          <tbody>
            {HARNESS_MEASURES.map((measure) => (
              <MeasureRow key={measure.key} measure={measure} overall={overall} support={support} />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
