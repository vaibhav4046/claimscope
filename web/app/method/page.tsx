import type { Metadata } from "next";
import { Architecture } from "@/components/method/Architecture";
import { Guardrails, HonestLimits } from "@/components/method/Limits";
import { PlainEnglish } from "@/components/method/PlainEnglish";
import { RealVersusSimulated } from "@/components/method/RealVersusSimulated";
import { SourcesTable } from "@/components/method/SourcesTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import type { Manifest } from "@/lib/contracts";
import { DataError, getManifest } from "@/lib/data";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = {
  title: "Method and limits",
  description:
    "Where the data comes from and under what licence, what is real and what is simulated, how the investigator is kept honest, and what ClaimScope cannot tell you.",
};

function loadManifest(): Manifest | null {
  try {
    return getManifest();
  } catch (error) {
    if (error instanceof DataError) return null;
    throw error;
  }
}

export default function MethodPage() {
  const manifest = loadManifest();
  return (
    <>
      <PageHeader
        title="Method and limits"
        lede="Where every figure comes from, what is real and what is made up, the rules the investigator runs under, and what none of this proves."
        cells={[
          { label: "Sources", value: <span className="num">{manifest ? manifest.sources.length : "Not built"}</span> },
          { label: "Manifest built", value: <span className="num">{manifest ? formatDate(manifest.generatedAt) : "Not built"}</span> },
          {
            label: "Claims",
            value: (
              <span className="flex flex-wrap gap-1.5">
                <Provenance kind="simulated" />
              </span>
            ),
          },
          { label: "Decision", value: "A person approves every outcome" },
        ]}
      />
      <Section
        id="plain-english"
        title="In plain English"
        caption="For someone who runs a claims operation and wants to know what this is, without the machinery."
        spacing="loose"
      >
        <PlainEnglish />
      </Section>
      <Section
        id="real-versus-simulated"
        title="Real and simulated"
        caption="The tag beside a number on any sheet is one of these."
      >
        <RealVersusSimulated />
      </Section>
      <Section
        id="sources"
        title="Data sources and licences"
        caption="Each raw input with the licence it was published under and a hash of the exact file used."
        aside={<Provenance kind="real" />}
      >
        <SourcesTable manifest={manifest} />
      </Section>
      <Section id="architecture" title="Architecture" caption="The path a figure takes from a public file to this page.">
        <Architecture />
      </Section>
      <Section
        id="guardrails"
        title="How the investigator is kept honest"
        caption="Enforced in code. The case file shows the checks that run for each investigation as guardrail events in the trace."
      >
        <Guardrails />
      </Section>
      <Section id="limits" title="Honest limits" caption="What ClaimScope cannot claim.">
        <HonestLimits />
      </Section>
    </>
  );
}
