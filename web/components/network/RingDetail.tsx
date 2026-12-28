import { ChartFrame } from "@/components/charts/ChartFrame";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import type { Ring } from "@/lib/contracts/rings";
import { formatGbp, formatInt } from "@/lib/format";
import { GraphLegend } from "./GraphLegend";
import { RingGraph } from "./RingGraph";
import { RingMembers, type MemberRow } from "./RingMembers";
import { RingSummary } from "./RingSummary";
import { describeLinks, membersOf, ringHeadline, type LinkRow } from "./ring-describe";
import { KIND_NAME, STRENGTH_COPY } from "./ring-kinds";
import { LAYOUT_TICKS, layoutRing } from "./ring-layout";

/** Case facts of a member claim that has a case file. A claim without them has no case to open. */
export interface MemberFacts {
  amountClaimed: number;
  lossDate: string;
}

interface RingDetailProps {
  ring: Ring;
  facts: ReadonlyMap<string, MemberFacts>;
  /** True when the ring was not picked by the reader, so the page says which one it chose. */
  isDefault: boolean;
}

const GRAPH_WIDTH = 720;
const GRAPH_HEIGHT = 480;

function LinkTable({ rows }: { rows: readonly LinkRow[] }) {
  return (
    <table className="ledger">
      <caption className="sr-only">Every link in the ring: the claim, the shared item and how strong the link is</caption>
      <thead>
        <tr>
          <th scope="col">From</th>
          <th scope="col">To</th>
          <th scope="col">Shared item</th>
          <th scope="col">Strength</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <td className="num">{row.from}</td>
            <td className="num">{row.to}</td>
            <td>{KIND_NAME[row.kind]}</td>
            <td>{STRENGTH_COPY[row.strength].title}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeakBanner() {
  return (
    <p role="note" className="mb-6 border border-dashed border-ink-3 bg-paper-2 px-4 py-3 text-sm text-ink">
      <strong className="font-semibold">Weak links only:</strong> these claims share an address or a supplier. Households
      and busy repairers do this innocently, so this group is not evidence of a ring.
    </p>
  );
}

/** One ring in full: the sentence, the drawing, the summary beside it and the claims underneath. */
export function RingDetail({ ring, facts, isDefault }: RingDetailProps) {
  const layout = layoutRing(ring, GRAPH_WIDTH, GRAPH_HEIGHT);
  const members: MemberRow[] = membersOf(ring).map((member) => ({
    ...member,
    amountClaimed: facts.get(member.claimId)?.amountClaimed ?? null,
    lossDate: facts.get(member.claimId)?.lossDate ?? null,
  }));
  const caption = isDefault
    ? "Showing the highest-scoring ring. Choose another from the list below."
    : `${formatInt(ring.size)} claims, ${formatGbp(ring.totalClaimed)} claimed.`;
  const subtitle =
    layout.hiddenNodes > 0
      ? `Showing the ${formatInt(layout.nodes.length)} best-connected of ${formatInt(layout.totalNodes)} nodes. The table below the drawing lists every link.`
      : undefined;

  return (
    <Section
      id="ring-detail"
      title={ring.id}
      caption={caption}
      spacing="tight"
      aside={
        <>
          <span className={`tag ${ring.weakLinksOnly ? "border-dashed" : ""}`}>
            {ring.weakLinksOnly ? "Weak links only" : "Strong links present"}
          </span>
          <Provenance kind="simulated" />
        </>
      }
    >
      {ring.weakLinksOnly ? <WeakBanner /> : null}
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <ChartFrame
          title={ringHeadline(ring)}
          subtitle={subtitle}
          source={
            <>
              Source: simulated claims book, linked by shared ids. The layout is a fixed {LAYOUT_TICKS}-step force
              simulation, so the same ring always draws the same way.
            </>
          }
          table={<LinkTable rows={describeLinks(ring)} />}
        >
          <RingGraph layout={layout} weakLinksOnly={ring.weakLinksOnly} openable={new Set(facts.keys())} />
          <div className="mt-5 border-t border-rule pt-4">
            <GraphLegend layout={layout} />
          </div>
        </ChartFrame>
        <aside aria-label={`Summary of ${ring.id}`} className="min-w-0">
          <RingSummary ring={ring} />
        </aside>
      </div>
      <h3 className="mt-10 font-serif text-lg text-ink">Claims in {ring.id}</h3>
      <div className="mt-3">
        <RingMembers ringId={ring.id} rows={members} />
      </div>
    </Section>
  );
}
