import type { ReactNode } from "react";
import type { Evidence, Finding, InvestigationReport, Recommendation, Severity } from "@/lib/contracts";
import { Icon, type IconName } from "@/components/ui/Icon";
import { formatInt } from "@/lib/format";
import { splitModelNote } from "@/lib/harness/model-note";
import { EvidenceChip } from "./EvidenceChip";
import { FindingFeedback } from "./FindingFeedback";
import {
  CONFIDENCE_WORDS,
  PLANNER_LABELS,
  RECOMMENDATION_LABELS,
  SEVERITY_LEVEL,
  prettyJson,
  safeLegislationUrl,
} from "./reportCopy";
import { TOOL_LABELS } from "./traceCopy";

/**
 * The report, written like a short file note: the recommendation first, then each finding with its
 * evidence citations in the margin, then the evidence itself, the law, the next steps and what could
 * not be established. Every sentence in it is built from the evidence by the harness, whichever
 * planner ran; the verifier re-checks its numbers against the cited evidence ("numeric grounding").
 * A language model's own words appear only in the labelled "Model note, unverified" block at the end.
 * Nothing here is computed; it renders the report as filed.
 */

const RECOMMENDATION_ICON: Record<Recommendation, IconName> = {
  pay: "check",
  request_info: "help",
  refer_siu: "flag",
  escalate_human: "user",
};

/** Margin column for citations and ids. Container queries, because the report sits in a column. */
const MARGIN_ROW = "grid gap-x-5 gap-y-2 py-4 @md:grid-cols-[6.5rem_minmax(0,1fr)]";

function Block({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`report-${id}`} className="mt-9 border-t border-rule-strong pt-3">
      <h4 id={`report-${id}`} className="font-serif text-lg font-medium text-ink">
        {title}
      </h4>
      {note ? <p className="mt-0.5 text-sm text-ink-3">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function MetaCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-e border-rule-strong px-3 py-2">
      <dt className="label">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function Headline({ report }: { report: InvestigationReport }) {
  const needsPeople = report.recommendation === "refer_siu" || report.recommendation === "escalate_human";
  return (
    <header className={`border p-4 @md:p-5 ${needsPeople ? "border-signal bg-signal-wash" : "border-rule-strong bg-paper-2"}`}>
      <p className="label">Recommendation for {report.caseId}</p>
      <div className="mt-1.5 flex items-start gap-3">
        <Icon
          name={RECOMMENDATION_ICON[report.recommendation]}
          size={26}
          className={`mt-1 shrink-0 ${needsPeople ? "text-signal-ink" : "text-ink"}`}
        />
        <h3 className="font-serif text-2xl font-medium leading-tight tracking-tight text-ink @lg:text-3xl">
          {RECOMMENDATION_LABELS[report.recommendation]}
        </h3>
      </div>
      <dl className="mt-4 grid grid-cols-2 border-s border-t border-rule-strong bg-raised @md:grid-cols-4">
        <MetaCell label="Confidence">{CONFIDENCE_WORDS[report.confidence]}</MetaCell>
        <MetaCell label="Planner">
          {PLANNER_LABELS[report.planner]}
          {report.model ? <span className="num block text-xs font-normal text-ink-3">{report.model}</span> : null}
        </MetaCell>
        <MetaCell label="Steps">
          <span className="num">{formatInt(report.steps)}</span>
        </MetaCell>
        <MetaCell label="Tool calls">
          <span className="num">{formatInt(report.toolCalls)}</span>
        </MetaCell>
      </dl>
    </header>
  );
}

function SeverityTag({ severity }: { severity: Severity }) {
  const { label, filled } = SEVERITY_LEVEL[severity];
  return (
    <span className="tag">
      <span aria-hidden="true" className="flex items-end gap-px">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            style={{ height: 4 + step * 2 }}
            className={`block w-[3px] ${step <= filled ? (severity === "high" ? "bg-signal" : "bg-ink") : "bg-rule-strong"}`}
          />
        ))}
      </span>
      <span>Severity: {label}</span>
    </span>
  );
}

function FindingRow({ finding, report, index }: { finding: Finding; report: InvestigationReport; index: number }) {
  const statementId = `finding-${report.caseId}-${index}`;
  return (
    <li className={MARGIN_ROW}>
      <div className="@md:col-start-2 @md:row-start-1">
        <SeverityTag severity={finding.severity} />
        <p id={statementId} className="doc-text mt-1.5 text-base">
          {finding.statement}
        </p>
        <FindingFeedback caseId={report.caseId} planner={report.planner} finding={finding} statementId={statementId} />
      </div>
      <div className="flex flex-wrap content-start gap-1.5 @md:col-start-1 @md:row-start-1">
        <span className="sr-only">Evidence:</span>
        {finding.evidenceIds.map((id) => (
          <EvidenceChip key={id} id={id} />
        ))}
      </div>
    </li>
  );
}

function EvidenceRow({ item }: { item: Evidence }) {
  return (
    <li className={`${MARGIN_ROW} py-3`}>
      <span className="num text-sm font-medium text-ink">{item.id}</span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="num text-sm text-ink">{item.tool}</span>
          <span className="text-xs text-ink-3">{TOOL_LABELS[item.tool]}</span>
        </p>
        <p className="mt-0.5 text-sm text-ink-2">{item.summary}</p>
        <details className="mt-0.5">
          <summary className="inline-block py-1 text-xs font-medium text-data underline underline-offset-2">Data</summary>
          <pre
            role="region"
            aria-label={`Data for evidence ${item.id}`}
            tabIndex={0}
            className="num mt-1 max-h-64 overflow-auto border border-rule bg-paper-2 p-2 text-xs"
          >
            {prettyJson(item.data)}
          </pre>
        </details>
      </div>
    </li>
  );
}

function LawList({ citations }: { citations: InvestigationReport["lawCitations"] }) {
  if (citations.length === 0) return <p className="text-sm text-ink-2">No statute was cited for this recommendation.</p>;
  return (
    <ul className="space-y-4">
      {citations.map((citation) => {
        const href = safeLegislationUrl(citation.url);
        return (
          <li key={citation.chunkId}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-serif text-md">
                {citation.citation}
                <Icon name="external" size={14} />
                <span className="sr-only">(opens legislation.gov.uk in a new tab)</span>
              </a>
            ) : (
              <span className="font-serif text-md text-ink">
                {citation.citation} <span className="tag">Shown as text: not a legislation.gov.uk link</span>
              </span>
            )}
            <p className="doc-text mt-0.5 text-base">{citation.why}</p>
          </li>
        );
      })}
    </ul>
  );
}

function ApprovalStrip({ report }: { report: InvestigationReport }) {
  return (
    <p className="mt-5 flex items-start gap-2.5 border-y border-rule-strong py-2.5 text-sm text-ink">
      <Icon name="shield" size={18} className="mt-0.5 shrink-0" />
      <span>
        <strong className="font-semibold">A person approves every outcome.</strong> This is a recommendation, not a decision: the
        harness never pays, declines or refers a claim.{" "}
        <code className="num whitespace-nowrap text-xs text-ink-3">requiresHumanApproval: {String(report.requiresHumanApproval)}</code>
      </span>
    </p>
  );
}

function FindingsList({ report }: { report: InvestigationReport }) {
  if (report.findings.length === 0) return <p className="text-sm text-ink-2">The harness recorded no findings for this case.</p>;
  return (
    <ol aria-label="Findings" className="divide-y divide-rule border-y border-rule">
      {report.findings.map((finding, index) => (
        <FindingRow key={`${index}-${finding.statement}`} finding={finding} report={report} index={index} />
      ))}
    </ol>
  );
}

function NextSteps({ steps }: { steps: readonly string[] }) {
  if (steps.length === 0) return <p className="text-sm text-ink-2">The harness suggested no further steps.</p>;
  return (
    <ol className="doc-text list-decimal space-y-1.5 ps-5 text-base marker:text-ink-3">
      {steps.map((step, index) => (
        <li key={`${index}-${step}`}>{step}</li>
      ))}
    </ol>
  );
}

/** Limits are never empty by contract, so the box always has something to say. */
function Limits({ limits }: { limits: readonly string[] }) {
  return (
    <ul className="doc-text list-[square] space-y-1.5 border border-dashed border-rule-strong py-3 pe-4 ps-8 text-base marker:text-ink-3">
      {limits.map((limit, index) => (
        <li key={`${index}-${limit}`}>{limit}</li>
      ))}
    </ul>
  );
}

/** The language model's one line of free text. It is not part of the evidence-checked record. */
function ModelNote({ note }: { note: string }) {
  return (
    <Block
      id="model-note"
      title="Model note, unverified"
      note="Written by the language model. Not checked against the evidence; the findings above are the record built from it."
    >
      <p className="doc-text border border-dashed border-rule-strong px-4 py-3 text-base">{note}</p>
    </Block>
  );
}

export function ReportView({ report }: { report: InvestigationReport }) {
  const { limits, note } = splitModelNote(report.limits);
  return (
    <article aria-label={`Investigation report for ${report.caseId}`} className="@container">
      <Headline report={report} />
      <ApprovalStrip report={report} />
      <p className="doc-text mt-6">{report.summary}</p>

      <Block
        id="findings"
        title="Findings"
        note="Each finding cites the evidence behind it. Select a citation to jump to that step in the trace. Mark a finding right or wrong to send it to the review queue."
      >
        <FindingsList report={report} />
      </Block>

      <Block id="evidence" title="Evidence" note="What each tool returned. The data is exactly what the harness saw.">
        <ol aria-label="Evidence" className="divide-y divide-rule border-y border-rule">
          {report.evidence.map((item) => (
            <EvidenceRow key={item.id} item={item} />
          ))}
        </ol>
      </Block>

      <Block id="law" title="Law" note="Statutes cited, from the statute search over legislation.gov.uk.">
        <LawList citations={report.lawCitations} />
      </Block>

      <Block id="next" title="Next steps">
        <NextSteps steps={report.nextSteps} />
      </Block>

      <Block id="limits" title="Limits" note="What this analysis could not establish.">
        <Limits limits={limits} />
      </Block>

      {note === undefined ? null : <ModelNote note={note} />}
    </article>
  );
}
