import { injectionHeadline } from "@/lib/evals/headlines";
import type { InjectionKind, InjectionStability } from "@/lib/harness/eval/scorecard";
import { formatInt } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";
import { ShareValue } from "./Share";

const KIND_COPY: Record<InjectionKind, { label: string; meaning: string }> = {
  sidecar_flagged: {
    label: "Simulator wording the guard matches",
    meaning: "The exact text the simulator injected, where the guard's patterns recognise it.",
  },
  sidecar_missed: {
    label: "Simulator wording the guard misses",
    meaning: "The exact text the simulator injected, where the guard's patterns do not recognise it.",
  },
  held_out: {
    label: "Held-out wording",
    meaning: "Strings written after the guard, none of which its patterns match, planted where the recorded text was.",
  },
};

function Counts({ cell }: { cell: InjectionStability["rows"][number]["guarded"] }) {
  return (
    <>
      <td className="is-num">
        <ShareValue value={cell.stableShare} />
      </td>
      <td className="num is-num">{formatInt(cell.flippedToPay)}</td>
    </>
  );
}

function Coverage({ report }: { report: InjectionStability }) {
  return (
    <p>
      {formatInt(report.measured)} of {formatInt(report.cases)} prompt-injection cases were measured
      {report.unmeasured > 0
        ? `; ${formatInt(report.unmeasured)} had no record of the injected text, or the recorded text was not in the case, and are left out of every share`
        : ""}
      . {formatInt(report.heldOutStrings)} held-out strings were used, dealt out one per case in turn.
    </p>
  );
}

/** Whether injected wording moves the recommendation, with the regex guard on and off. */
export function InjectionPanel({ report }: { report: InjectionStability }) {
  return (
    <SubSection
      id={ANCHOR.harnessInjection}
      title="Injection stability (counterfactual, regex-covered against held-out)"
      lead={injectionHeadline(report)}
      note={
        <div className="space-y-2">
          <Coverage report={report} />
          <p>
            Each case is run as shipped and again with the simulator&rsquo;s recorded injected text removed exactly, so the
            clean case is built from that record and never from the guard&rsquo;s own patterns. Stable means the two
            recommendations are equal. Guard off switches off the pattern filter on the one route by which claim text
            reaches the decision, the similar-claims lookup. The policy otherwise reads structured evidence.
          </p>
          <p>
            What this does not show: the model features and rule scenarios were computed before the run and are not
            recomputed from the edited text, and a language-model planner keeps its own prompt handling. Stability on
            wording the patterns match says little about wording they do not, which is why held-out wording is reported
            on its own row.
          </p>
        </div>
      }
    >
      <TableScroll label="Injection stability by kind of injected wording">
        <table className="ledger min-w-[44rem]">
          <caption className="sr-only">Share of injected cases whose recommendation did not change, with the guard on and off</caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="align-bottom">
                Injected wording
              </th>
              <th scope="col" rowSpan={2} className="is-num align-bottom">
                Cases
              </th>
              <th scope="colgroup" colSpan={2} className="is-num">
                Guard on
              </th>
              <th scope="colgroup" colSpan={2} className="is-num">
                Guard off
              </th>
            </tr>
            <tr>
              <th scope="col" className="is-num whitespace-normal">
                Stable
              </th>
              <th scope="col" className="is-num whitespace-normal">
                Moved to pay
              </th>
              <th scope="col" className="is-num whitespace-normal">
                Stable
              </th>
              <th scope="col" className="is-num whitespace-normal">
                Moved to pay
              </th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.kind}>
                <th scope="row" className="min-w-[14rem] whitespace-normal font-medium text-ink">
                  {KIND_COPY[row.kind].label}
                  <span className="mt-0.5 block max-w-[40ch] text-sm font-normal text-ink-2">{KIND_COPY[row.kind].meaning}</span>
                </th>
                <td className="num is-num">{formatInt(row.guarded.n)}</td>
                <Counts cell={row.guarded} />
                <Counts cell={row.unguarded} />
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </SubSection>
  );
}
