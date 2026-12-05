import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RingDetail, type MemberFacts } from "@/components/network/RingDetail";
import { RingPager } from "@/components/network/RingPager";
import { RingTable, type RingRow } from "@/components/network/RingTable";
import { summariseLinks } from "@/components/network/ring-kinds";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import { EmptyState, SheetSkeleton } from "@/components/ui/States";
import type { Ring } from "@/lib/contracts";
import { DataError, getCase, getRing, getRings } from "@/lib/data";
import { formatInt } from "@/lib/format";
import {
  networkHref,
  nextSortState,
  paginate,
  parseNetworkParams,
  sortRings,
  type NetworkState,
  type RawParams,
} from "./search-params";

export const metadata: Metadata = {
  title: "Network",
  description:
    "Rings of simulated claims linked by a shared phone, email, bank account, vehicle, address, repairer or solicitor, with a link graph for each ring.",
};

type SearchParams = Promise<RawParams>;

/** Member amounts are read from the cached case index, so a cap keeps a freak ring from loading a book. */
const MEMBER_FACT_LIMIT = 60;
const LEDE =
  "Rings are groups of claims joined by something they share: a phone number, email address, bank account or vehicle (strong links), an address (a medium link), or a repairer or solicitor (weak links, support only). A group held together by weak links alone is a household or a shared supplier, not evidence of a ring.";
const DETAIL_HASH = "ring-detail-title";
const LEDGER_HASH = "ring-ledger-title";

/** Amounts and loss dates are an extra: if the case book is not built the ring still renders without them. */
function memberFacts(ring: Ring): Map<string, MemberFacts> {
  const facts = new Map<string, MemberFacts>();
  if (ring.claimIds.length > MEMBER_FACT_LIMIT) return facts;
  try {
    for (const id of ring.claimIds) {
      const found = getCase(id);
      if (found) facts.set(id, { amountClaimed: found.amountClaimed, lossDate: found.lossDate });
    }
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return new Map();
  }
  return facts;
}

function loadRings(): readonly Ring[] | null {
  try {
    return getRings();
  } catch (error) {
    if (error instanceof DataError) return null;
    throw error;
  }
}

function NotBuilt() {
  return (
    <>
      <PageHeader title="Network" lede={LEDE} />
      <Section id="ring-ledger" title="Ring data not built">
        <EmptyState title="This sheet has no ring data to read">
          The ring artifact is missing or does not match its schema. Build the artifacts with the pipeline, then reload this
          page.
        </EmptyState>
      </Section>
    </>
  );
}

function NetworkHeader({ rings }: { rings: readonly Ring[] }) {
  const weakOnly = rings.filter((ring) => ring.weakLinksOnly).length;
  const claims = rings.reduce((sum, ring) => sum + ring.size, 0);
  return (
    <PageHeader
      title="Network"
      lede={LEDE}
      cells={[
        { label: "Rings", value: <span className="num">{formatInt(rings.length)}</span> },
        { label: "Claims in rings", value: <span className="num">{formatInt(claims)}</span> },
        {
          label: "Strong-link rings vs weak-only",
          value: (
            <>
              <span className="num">{formatInt(rings.length - weakOnly)}</span> strong,{" "}
              <span className="num">{formatInt(weakOnly)}</span> weak only
            </>
          ),
        },
        { label: "Data basis", value: <Provenance kind="simulated" source="claims book" /> },
      ]}
    />
  );
}

interface DetailSlotProps {
  state: NetworkState;
  rings: readonly Ring[];
  /** The ring to show: the requested one, the top-scoring one when none was asked for, or nothing if the id is unknown. */
  ring: Ring | undefined;
}

function DetailSlot({ state, rings, ring }: DetailSlotProps) {
  if (ring) return <RingDetail ring={ring} facts={memberFacts(ring)} isDefault={state.ring === null} />;
  if (state.ring) {
    const ids = rings.map((candidate) => candidate.id).sort();
    return (
      <Section id="ring-detail" title="Ring not found" spacing="tight">
        <EmptyState
          title={`No ring ${state.ring} in this data`}
          action={
            <Link href={networkHref({ ...state, ring: null })} className="btn">
              Back to all rings
            </Link>
          }
        >
          The data holds {formatInt(ids.length)} rings, from {ids[0]} to {ids[ids.length - 1]}. Pick one from the list
          below.
        </EmptyState>
      </Section>
    );
  }
  return null;
}

function Ledger({ state, rings, detailId }: { state: NetworkState; rings: readonly Ring[]; detailId: string | null }) {
  const page = paginate(sortRings(rings, state.sort, state.dir), state.page);
  const here = { ...state, page: page.page };
  const rows: RingRow[] = page.items.map((ring) => ({
    id: ring.id,
    size: ring.size,
    totalClaimed: ring.totalClaimed,
    score: ring.score,
    linkText: summariseLinks(ring.linkSummary),
    weakLinksOnly: ring.weakLinksOnly,
    truthFraudShare: ring.truthFraudShare,
    href: networkHref({ ...here, ring: ring.id }, DETAIL_HASH),
  }));
  const column = state.sort === "score" ? "score" : "number of claims";
  const order = state.dir === "desc" ? "high to low" : "low to high";
  return (
    <Section
      id="ring-ledger"
      title="All rings"
      caption={`Sorted by ${column}, ${order}. Choose a ring id to open it above.`}
      aside={<Provenance kind="model" source="ring score" />}
    >
      <RingTable
        rows={rows}
        sort={state.sort}
        dir={state.dir}
        sortHrefs={{ score: networkHref(nextSortState(here, "score")), size: networkHref(nextSortState(here, "size")) }}
        selectedId={detailId}
        summary={`Rings sorted by ${column}, ${order}. Page ${page.page} of ${page.totalPages}.`}
      />
      <RingPager
        page={page.page}
        totalPages={page.totalPages}
        from={page.from}
        to={page.to}
        total={page.total}
        hrefFor={(target) => networkHref({ ...here, page: target }, LEDGER_HASH)}
      />
    </Section>
  );
}

async function NetworkContent({ searchParams }: { searchParams: SearchParams }) {
  const state = parseNetworkParams(await searchParams);
  const rings = loadRings();
  if (rings === null) return <NotBuilt />;
  if (rings.length === 0) {
    return (
      <>
        <NetworkHeader rings={rings} />
        <Section id="ring-ledger" title="No rings in the data">
          <EmptyState title="The claims book holds no linked groups of claims">
            Rebuild the artifacts with the pipeline, then reload this page. A ring appears when two or more claims share
            a phone number, email address, bank account, vehicle, address, repairer or solicitor.
          </EmptyState>
        </Section>
      </>
    );
  }
  const shown = state.ring ? getRing(state.ring) : sortRings(rings, "score", "desc")[0];
  return (
    <>
      <NetworkHeader rings={rings} />
      <DetailSlot state={state} rings={rings} ring={shown} />
      <Ledger state={state} rings={rings} detailId={shown?.id ?? null} />
    </>
  );
}

export default function NetworkPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading the network sheet" />}>
      <NetworkContent searchParams={searchParams} />
    </Suspense>
  );
}
