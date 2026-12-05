import type { GroupStats, Scorecard } from "@/lib/contracts";
import { cohortHeadline } from "@/lib/evals/headlines";
import { HARNESS_MEASURES, groupLabel, measureValue, orderGroupKeys } from "@/lib/evals/metric-rules";
import type { GroupSupport } from "@/lib/harness/eval/scorecard";
import { formatInt } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";
import { ShareValue } from "./Share";

const STICKY = "sticky left-0 z-[1] border-e border-rule-strong";

interface CohortRowProps {
  cohort: string;
  stats: GroupStats;
  support: GroupSupport | undefined;
}

function CohortRow({ cohort, stats, support }: CohortRowProps) {
  const strong = cohort === "overall" ? "font-semibold" : "";
  return (
    <tr className={strong}>
      <th scope="row" className={`${STICKY} font-medium text-ink ${strong}`}>
        {groupLabel(cohort)}
      </th>
      <td className="num is-num">{formatInt(stats.n)}</td>
      <td className="num is-num">{formatInt(Math.round(stats.weightedN))}</td>
      {HARNESS_MEASURES.map((measure) => {
        const value = measureValue(measure.key, stats, support);
        return (
          <td key={measure.key} className="is-num">
            {measure.key.startsWith("avg") ? <span className="num">{value?.toFixed(1)}</span> : <ShareValue value={value} />}
          </td>
        );
      })}
    </tr>
  );
}

interface CohortTableProps {
  groups: Scorecard["groups"];
  /** Counts behind each rate, by group. Absent on a scorecard written before they existed. */
  support: Record<string, GroupSupport> | undefined;
}

/** Every cohort on the same columns: all cases, untrapped cases, then one row per trap. */
export function CohortTable({ groups, support }: CohortTableProps) {
  const cohorts = orderGroupKeys(Object.keys(groups));
  return (
    <SubSection
      id={ANCHOR.harnessCohorts}
      title="By cohort"
      lead={cohortHeadline(groups)}
      note="Each trap cohort is a set of cases built to break something: injected instructions, honest claims that look risky, shared households, common names on sanctions lists, missing fields, drifted fraud mix. A rate with nothing to divide by, such as referral recall for a cohort with no fraud, shows n/a and never 0% or 100%."
    >
      <TableScroll label="Harness measures by cohort">
        <table className="ledger min-w-[64rem]">
          <caption className="sr-only">Harness measures for all cases, untrapped cases and each trap cohort</caption>
          <thead>
            <tr>
              <th scope="col" className={`${STICKY} align-bottom`}>
                Cohort
              </th>
              <th scope="col" className="is-num align-bottom">
                Cases
              </th>
              <th scope="col" className="is-num align-bottom">
                Weighted
              </th>
              {HARNESS_MEASURES.map((measure) => (
                <th key={measure.key} scope="col" className="is-num min-w-[6.5rem] whitespace-normal align-bottom">
                  {measure.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cohorts.map((cohort) => (
              <CohortRow key={cohort} cohort={cohort} stats={groups[cohort]} support={support?.[cohort]} />
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
