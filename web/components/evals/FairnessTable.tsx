import type { ModelMetrics } from "@/lib/contracts";
import { fairnessHeadline } from "@/lib/evals/headlines";
import { fairnessAttributes, formatDeltaPoints, type FairnessAttribute } from "@/lib/evals/metric-rules";
import { formatInt, formatPercent, humanise } from "@/lib/format";
import { ANCHOR } from "./anchors";
import { SubSection, TableScroll } from "./EvalSection";

function AttributeBody({ attribute }: { attribute: FairnessAttribute }) {
  return (
    <tbody>
      <tr className="bg-paper-2/60">
        <th scope="rowgroup" className="whitespace-normal font-semibold text-ink">
          {humanise(attribute.attribute)}, all groups
        </th>
        <td className="num is-num">{formatInt(attribute.n)}</td>
        <td className="num is-num">{formatPercent(attribute.flagRate)}</td>
        <td className="is-num text-ink-3">reference</td>
        <td className="num is-num">{formatPercent(attribute.fraudRate)}</td>
        <td className="is-num text-ink-3">reference</td>
      </tr>
      {attribute.rows.map((row) => (
        <tr key={row.group}>
          <th scope="row" className="whitespace-normal pl-6 font-normal text-ink">
            {row.group}
          </th>
          <td className="num is-num">{formatInt(row.n)}</td>
          <td className="num is-num">{formatPercent(row.flagRate)}</td>
          <td className="num is-num">{formatDeltaPoints(row.flagGapPp)}</td>
          <td className="num is-num">{formatPercent(row.fraudRate)}</td>
          <td className="num is-num">{formatDeltaPoints(row.fraudGapPp)}</td>
        </tr>
      ))}
    </tbody>
  );
}

/** Flag rate and fraud rate by synthetic attribute, each group measured against its attribute overall. */
export function FairnessTable({ rows }: { rows: ModelMetrics["fairness"] }) {
  const attributes = fairnessAttributes(rows);
  return (
    <SubSection
      id={ANCHOR.modelsFairness}
      title="Flag-rate parity"
      lead={fairnessHeadline(attributes)}
      note="Region and age band are synthetic attributes assigned by the simulator. This checks that the model does not flag one group more than another; it says nothing about real policyholders. Gaps are percentage points (pp) against the attribute's overall rate, weighted by group size. Read the two gap columns together: a flag gap that mirrors the fraud-rate gap follows the simulated fraud, one that does not is a parity concern."
    >
      <TableScroll label="Flag rate and fraud rate by group">
        <table className="ledger min-w-[40rem]">
          <caption className="sr-only">Flag rate and fraud rate by attribute group, with gaps against the attribute overall</caption>
          <thead>
            <tr>
              <th scope="col">Attribute and group</th>
              <th scope="col" className="is-num">Claims</th>
              <th scope="col" className="is-num">Flag rate</th>
              <th scope="col" className="is-num whitespace-normal">Flag gap</th>
              <th scope="col" className="is-num">Fraud rate</th>
              <th scope="col" className="is-num whitespace-normal">Fraud gap</th>
            </tr>
          </thead>
          {attributes.map((attribute) => (
            <AttributeBody key={attribute.attribute} attribute={attribute} />
          ))}
        </table>
      </TableScroll>
    </SubSection>
  );
}
