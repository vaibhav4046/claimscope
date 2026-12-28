import { ClaimFacts } from "@/components/case/ClaimFacts";
import { CollisionCheck } from "@/components/case/CollisionCheck";
import { ContributionBars } from "@/components/case/ContributionBars";
import { DarkData } from "@/components/case/DarkData";
import { RingSection } from "@/components/case/RingSection";
import { ScenarioList } from "@/components/case/ScenarioList";
import { ScoreSummary } from "@/components/case/ScoreSummary";
import { ScreeningSection } from "@/components/case/ScreeningSection";
import { SheetNav, type SheetNavItem } from "@/components/case/SheetNav";
import { WhatIfPanel } from "@/components/case/WhatIfPanel";
import { InvestigatorPanel } from "@/components/investigator/InvestigatorPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { Provenance } from "@/components/ui/Provenance";
import { Section } from "@/components/ui/Section";
import type { CaseFile, FeatureSpec, Ring, Stats19Summary } from "@/lib/contracts";
import { formatDate, formatGbp } from "@/lib/format";
import { CLAIM_TYPE_LABEL } from "@/lib/triage/labels";

export interface CaseSheetProps {
  c: CaseFile;
  stats: Stats19Summary;
  ring: Ring | null;
  specs: readonly FeatureSpec[] | undefined;
  /** Whether this server has a language model the investigator could use. */
  llmReady: boolean;
}

function navItems(hasRing: boolean): SheetNavItem[] {
  return [
    { id: "investigator", label: "Investigator" },
    { id: "scenarios", label: "Scenarios" },
    { id: "score", label: "Score and what-if" },
    { id: "facts", label: "Claim facts" },
    { id: "documents", label: "Documents" },
    { id: "stats19", label: "STATS19 checks" },
    ...(hasRing ? [{ id: "ring", label: "Ring" }] : []),
    { id: "screening", label: "Screening" },
  ];
}

function Header({ c }: { c: CaseFile }) {
  const type = CLAIM_TYPE_LABEL[c.claimType];
  return (
    <PageHeader
      title={c.id}
      lede={`${c.claimant.name} claims ${formatGbp(c.amountClaimed)} for ${type.toLowerCase()} after a loss on ${formatDate(c.lossDate)}. Read the score, then the evidence behind it. The system recommends and a person decides.`}
      cells={[
        { label: "Claim type", value: type },
        { label: "Loss date", value: <span className="num">{formatDate(c.lossDate)}</span> },
        { label: "Amount claimed", value: <span className="num">{formatGbp(c.amountClaimed)}</span> },
        { label: "Split", value: <span className="capitalize">{c.split}</span> },
        {
          label: "Basis",
          value: (
            <span className="flex flex-wrap gap-1.5">
              <Provenance kind="simulated" />
              <Provenance kind="model" />
            </span>
          ),
        },
      ]}
    />
  );
}

function ScoreSection({ c, specs }: Pick<CaseSheetProps, "c" | "specs">) {
  return (
    <Section
      id="score"
      title="Score and what-if"
      caption="Each bar is how far one input moved the score from the model's baseline. They add up to the raw score."
      aside={<Provenance kind="model" />}
    >
      <ContributionBars contributions={c.risk.contributions} />
      <h3 className="mt-10 border-t border-rule pt-4 font-serif text-lg text-ink">What if the inputs were different?</h3>
      <div className="mt-3">
        <WhatIfPanel
          caseId={c.id}
          features={c.features}
          specs={specs}
          baseline={{
            probability: c.risk.probability,
            band: c.risk.band,
            conformal: c.risk.conformal,
            contributions: c.risk.contributions,
          }}
        />
      </div>
    </Section>
  );
}

/** Everything on one claim, in the order a reviewer works it: the score, the investigation, then the evidence. */
export function CaseSheet({ c, stats, ring, specs, llmReady }: CaseSheetProps) {
  return (
    <>
      <Header c={c} />
      <ScoreSummary c={c} />
      <SheetNav items={navItems(ring !== null)} />
      <Section
        id="investigator"
        title="Investigator"
        caption="Runs the checks, ties every finding to its evidence and writes a report. It recommends. It cannot pay or deny a claim."
        aside={<Provenance kind="model" />}
      >
        <InvestigatorPanel caseId={c.id} llmReady={llmReady} />
      </Section>
      <Section
        id="scenarios"
        title="Scenarios"
        caption="Documented rules, each with its threshold. A fired scenario can be checked by hand against the numbers beside it."
        aside={<Provenance kind="simulated" />}
      >
        <ScenarioList scenarios={c.scenarios} />
      </Section>
      <ScoreSection c={c} specs={specs} />
      <Section id="facts" title="Claim facts" aside={<Provenance kind="simulated" />}>
        <ClaimFacts c={c} />
      </Section>
      <Section
        id="documents"
        title="Narrative and documents"
        caption="Unstructured text, the part of a claim that most systems never read."
        aside={<Provenance kind="simulated" />}
      >
        <DarkData narrative={c.narrative} documents={c.documents} />
      </Section>
      <Section
        id="stats19"
        title="STATS19 checks"
        caption="The claim held against police-recorded collisions."
        aside={<Provenance kind="real" source="DfT STATS19" />}
      >
        <CollisionCheck c={c} stats={stats} />
      </Section>
      {ring ? (
        <Section id="ring" title="Ring" caption="Claims that share a contact, account, vehicle, address or repairer with this one." aside={<Provenance kind="model" />}>
          <RingSection ring={ring} claimId={c.id} />
        </Section>
      ) : null}
      <Section
        id="screening"
        title="Sanctions screening"
        caption="The claimant checked against the UK and OFAC lists before any payment."
        aside={<Provenance kind="real" source="UK and OFAC lists" />}
      >
        <ScreeningSection result={c.screening} />
      </Section>
      <div className="page-frame mt-16 pb-4">
        <p className="max-w-[70ch] border-t border-rule pt-4 text-sm text-ink-3">
          Every name, address, plate and document on this sheet is synthetic. Nothing here is paid or denied by the system: the
          buttons in the investigator record a decision for a person to review.
        </p>
      </div>
    </>
  );
}
