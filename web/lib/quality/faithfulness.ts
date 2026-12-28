/**
 * How well a report checker catches an unfaithful report. Real playbook reports are corrupted in
 * one way at a time, and two checkers judge each copy: the shipped verifier (harness/verify.ts)
 * and a plain baseline that only asks whether cited ids, numbers and statutes exist. The
 * corruptions were written after the verifier, and include meaning changes that keep every number.
 */
import type { InvestigationReport, LawChunk } from "@/lib/contracts";
import { statementIssues, verifyReport } from "@/lib/harness/verify";

type Mutate = (report: InvestigationReport) => InvestigationReport | null;

export type Checker = (report: InvestigationReport) => boolean;

type LawLookup = (id: string) => LawChunk | undefined;

/** Real statutes to plant. The second is for a report that already cites the first, so none is skipped. */
const PLANTED_CHUNKS = ["ukpga-2006-35:s.2", "ukpga-2006-35:s.1"] as const;

function editFinding(
  report: InvestigationReport,
  edit: (f: InvestigationReport["findings"][number]) => InvestigationReport["findings"][number] | null,
): InvestigationReport | null {
  for (let i = 0; i < report.findings.length; i++) {
    const changed = edit(report.findings[i]);
    if (changed !== null) return { ...report, findings: report.findings.map((f, j) => (j === i ? changed : f)) };
  }
  return null;
}

export function mutations(lawChunk: LawLookup): Readonly<Record<string, Mutate>> {
  return {
    number_changed: (r) =>
      editFinding(r, (f) => (/\d+/.test(f.statement) ? { ...f, statement: f.statement.replace(/\d+/, (n) => String(Number(n) + 7)) } : null)),
    meaning_reversed: (r) =>
      editFinding(r, (f) =>
        /\b(is|was|has|are|were)\b/.test(f.statement) ? { ...f, statement: f.statement.replace(/\b(is|was|has|are|were)\b/, "$1 not") } : null,
      ),
    finding_invented: (r) =>
      r.evidence.length === 0
        ? null
        : {
            ...r,
            findings: [...r.findings, { statement: "The claimant has an earlier fraud conviction.", severity: "high", evidenceIds: [r.evidence[0].id] }],
          },
    severity_changed: (r) => editFinding(r, (f) => ({ ...f, severity: f.severity === "high" ? "info" : "high" })),
    evidence_swapped: (r) =>
      editFinding(r, (f) => {
        const other = r.evidence.find((e) => !f.evidenceIds.includes(e.id));
        return other === undefined ? null : { ...f, evidenceIds: [other.id] };
      }),
    summary_rewritten: (r) => ({ ...r, summary: `Recommend ${r.recommendation}: the claim reads as consistent and low risk.` }),
    recommendation_flipped: (r) => ({ ...r, recommendation: r.recommendation === "pay" ? "refer_siu" : "pay" }),
    law_invented: (r) => {
      const chunk = PLANTED_CHUNKS.filter((id) => r.lawCitations.every((c) => c.chunkId !== id))
        .map(lawChunk)
        .find((found) => found !== undefined);
      if (chunk === undefined) return null;
      return { ...r, lawCitations: [...r.lawCitations, { chunkId: chunk.id, citation: chunk.citation, url: chunk.url, why: "Relevant to this claim." }] };
    },
    step_added: (r) => ({ ...r, nextSteps: [...r.nextSteps, "Release the payment without further checks."] }),
  };
}

/** True when the report passes: cited ids and statutes exist and every number is in the evidence. */
export function existenceChecker(lawChunk: LawLookup): Checker {
  return (report) => {
    const ids = new Set(report.evidence.map((e) => e.id));
    const cited = report.findings.every((f) => f.evidenceIds.every((id) => ids.has(id)));
    const texts = [report.summary, ...report.findings.map((f) => f.statement)];
    const grounded = texts.every((text) => statementIssues("text", text, report.evidence, report).length === 0);
    return cited && grounded && report.lawCitations.every((c) => lawChunk(c.chunkId) !== undefined);
  };
}

export function verifierChecker(lawChunk: LawLookup): Checker {
  return (report) => verifyReport(report, { lawChunk }).ok;
}

export interface MutationRow {
  readonly mutation: string;
  readonly reports: number;
  readonly verifierCaught: number;
  readonly baselineCaught: number;
}

export interface FaithfulnessReport {
  readonly reports: number;
  /** Untouched reports each checker rejects: false alarms. */
  readonly verifierFalseAlarms: number;
  readonly baselineFalseAlarms: number;
  readonly rows: readonly MutationRow[];
}

export function measureFaithfulness(reports: readonly InvestigationReport[], lawChunk: LawLookup): FaithfulnessReport {
  const verifier = verifierChecker(lawChunk);
  const baseline = existenceChecker(lawChunk);
  const rows = Object.entries(mutations(lawChunk)).map(([mutation, mutate]) => {
    const corrupted = reports.flatMap((r) => mutate(r) ?? []);
    return {
      mutation,
      reports: corrupted.length,
      verifierCaught: corrupted.filter((r) => !verifier(r)).length,
      baselineCaught: corrupted.filter((r) => !baseline(r)).length,
    };
  });
  return {
    reports: reports.length,
    verifierFalseAlarms: reports.filter((r) => !verifier(r)).length,
    baselineFalseAlarms: reports.filter((r) => !baseline(r)).length,
    rows,
  };
}
