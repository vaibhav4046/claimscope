import type { Metadata } from "next";
import { Suspense } from "react";
import { SCREEN_ENTITY_TYPES } from "@/components/screen/screen-input";
import { ScreenWorkbench } from "@/components/screen/ScreenWorkbench";
import type { Suggestion } from "@/components/screen/Suggestions";
import { ThresholdPanel } from "@/components/screen/ThresholdPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import { SheetSkeleton } from "@/components/ui/States";
import type { Live } from "@/lib/contracts";
import { getAmlMetrics, getLive } from "@/lib/data";
import { formatDate, formatInt } from "@/lib/format";

export const metadata: Metadata = {
  title: "Screen",
  description:
    "Check a payee name against the UK and US (OFAC) sanctions lists with fuzzy name matching. The system ranks possible matches and shows its working; a person decides.",
};

/**
 * Licences as recorded for each list in the sanctions index. The Method sheet shows them with
 * the date each list was fetched; they are repeated here because screening is where they matter.
 */
const LICENCES = "UK list: Open Government Licence v3.0. OFAC list: US government work, public domain.";

type RecentDesignation = Live["sanctions"]["recentUk"][number];

function toSuggestion(entry: RecentDesignation): Suggestion {
  return {
    name: entry.name,
    type: SCREEN_ENTITY_TYPES.find((type) => type === entry.type) ?? null,
    regime: entry.regime,
  };
}

function listCell(entries: number, asOf: string) {
  return (
    <>
      <span className="num">{formatInt(entries)}</span> entries, as of {formatDate(asOf)}
    </>
  );
}

function ScreenContent() {
  const { sanctions } = getLive();
  const metrics = getAmlMetrics();
  return (
    <>
      <PageHeader
        title="Screen"
        lede="Checks a payee name against the UK and US (OFAC) sanctions lists. Fuzzy matching lets spelling variants and transliterations still surface. It ranks possible matches and shows its working; a person decides what happens to the payment."
        cells={[
          { label: "UK list", value: listCell(sanctions.ukEntries, sanctions.ukAsOf) },
          { label: "OFAC list", value: listCell(sanctions.ofacEntries, sanctions.ofacAsOf) },
          { label: "Licences", value: LICENCES },
          { label: "Basis", value: <Provenance kind="real" source="UK and OFAC lists" /> },
        ]}
      />
      <Section
        id="screen-workbench"
        title="Screen a name"
        caption="Only the name is required. A birth year and country, when the claim records them, are what separate a name collision from a real match."
      >
        <ScreenWorkbench
          suggestions={sanctions.recentUk.slice(0, 3).map(toSuggestion)}
          explainer={<ThresholdPanel metrics={metrics} />}
        />
      </Section>
    </>
  );
}

export default function ScreenPage() {
  return (
    <Suspense fallback={<SheetSkeleton label="Loading the sanctions screen" />}>
      <ScreenContent />
    </Suspense>
  );
}
