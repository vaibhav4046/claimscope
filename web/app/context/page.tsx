import type { Metadata } from "next";
import { Suspense } from "react";
import { ClaimsBookStrip } from "@/components/overview/ClaimsBookStrip";
import { CollisionSheet } from "@/components/overview/CollisionSheet";
import { NextSteps } from "@/components/overview/NextSteps";
import { RoadRisk } from "@/components/overview/RoadRisk";
import { SanctionsPanel } from "@/components/overview/SanctionsPanel";
import { TimeOfWeek } from "@/components/overview/TimeOfWeek";
import { PageHeader, type TitleCell } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import { ErrorPanel, SheetSkeleton } from "@/components/ui/States";
import type { Live, ModelMetrics, Stats19Summary } from "@/lib/contracts";
import { DataError, getLive, getModelMetrics, getStats19 } from "@/lib/data";
import { formatDate, formatInt } from "@/lib/format";
import { formatYearRange } from "@/lib/overview/derive";

export const metadata: Metadata = {
  title: "Road data",
  description:
    "Real police-recorded collisions drawn as a density map, when they happen, how severe they are by speed limit, and the public sanctions lists behind the payee check. The claims are simulated.",
};

const LEDE =
  "ClaimScope is an investigation harness for UK motor claims: it scores claims, links them into rings, screens payees against sanctions lists and cites statute, then recommends an action for a person to decide. The claims are simulated; the collisions, sanctions lists and statutes behind them are real public data.";

type ClaimsBook = { ok: true; dataset: ModelMetrics["dataset"] } | { ok: false };

/** The model stage may not have run yet. That should not blank the sheets that rest on real data. */
function loadClaimsBook(): ClaimsBook {
  try {
    return { ok: true, dataset: getModelMetrics().dataset };
  } catch (error) {
    if (error instanceof DataError) return { ok: false };
    throw error;
  }
}

function titleCells(stats: Stats19Summary, live: Live, book: ClaimsBook): TitleCell[] {
  return [
    { label: "Real data", value: `STATS19, ${formatYearRange(stats.years)}, OGL v3` },
    {
      label: "Simulated",
      value: book.ok ? `${formatInt(book.dataset.claims)} motor claims` : "Claims book not built yet",
    },
    {
      label: "Live",
      value: `UK list ${formatDate(live.sanctions.ukAsOf)}, OFAC ${formatDate(live.sanctions.ofacAsOf)}`,
    },
    { label: "Decision", value: "A person approves every recommendation" },
  ];
}

function ClaimsBookMissing() {
  return (
    <section aria-label="Simulated claims book" className="page-frame mt-20">
      <ErrorPanel title="The simulated claims summary is not in this build">
        The collision and sanctions sheets above rest on real data and are complete. The claims figures come from the
        model stage: run <code>uv run python -m claimscope.models</code> in the pipeline folder to write them.
      </ErrorPanel>
    </section>
  );
}

function RealDataChapters({ stats }: { stats: Stats19Summary }) {
  return (
    <>
      <Section
        id="collisions"
        title="Great Britain, drawn by its collisions"
        spacing="tight"
        caption="Every collision the police recorded in the period, binned into hexagons and shaded by how many fall in each."
        aside={<Provenance kind="real" source="DfT STATS19, OGL v3" />}
      >
        <CollisionSheet stats={stats} />
      </Section>

      <Section
        id="when"
        title="When collisions happen"
        spacing="loose"
        aside={<Provenance kind="real" source="DfT STATS19, OGL v3" />}
      >
        <TimeOfWeek stats={stats} />
      </Section>

      <Section
        id="roads"
        title="Speed limits and crowded cars"
        spacing="loose"
        caption="Two real distributions that the harness compares simulated claims against."
        aside={<Provenance kind="real" source="DfT STATS19, OGL v3" />}
      >
        <RoadRisk stats={stats} />
      </Section>
    </>
  );
}

function LiveChapters({ live }: { live: Live }) {
  return (
    <>
      <Section
        id="sanctions"
        title="Sanctions lists, as of this build"
        spacing="loose"
        caption="The UK Sanctions List and the US OFAC Specially Designated Nationals list are public. The payee check reads both."
        aside={<Provenance kind="live" source="UK list, OFAC SDN" />}
      >
        <SanctionsPanel live={live} />
      </Section>

      <Section id="next" title="Where to go next" spacing="loose" className="mb-20">
        <NextSteps />
      </Section>
    </>
  );
}

function RoadDataContent() {
  const stats = getStats19();
  const live = getLive();
  const book = loadClaimsBook();
  return (
    <>
      <PageHeader title="Road data" lede={LEDE} cells={titleCells(stats, live, book)} />

      <RealDataChapters stats={stats} />

      {book.ok ? <ClaimsBookStrip dataset={book.dataset} /> : <ClaimsBookMissing />}

      <LiveChapters live={live} />
    </>
  );
}

export default function RoadDataPage() {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading the road data" />}>
      <RoadDataContent />
    </Suspense>
  );
}
