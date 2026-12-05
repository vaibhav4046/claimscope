/**
 * The report verifier. It re-checks any report, whoever wrote it, against the evidence ledger inside
 * the report and the statute corpus. It is a second line: every planner's report is built by
 * report.ts, and the verifier rejects anything that is not what that builder derives from the same
 * evidence.
 *
 *   - every evidence entry is valid output of the tool it names (a schema check; it does not
 *     recompute the tool, so it does not stop a caller who writes the ledger itself)
 *   - every finding is a statement the builder derives from the evidence, with the same citations
 *     and severity, so a qualitative claim cannot be added. Its numbers, dates and ids are also
 *     re-read against the cited evidence ("numeric grounding"): a tripwire for wording the builder
 *     did not write, not a proof that a statement is true
 *   - the summary and the next steps are the builder's, and the summary's numbers are in the evidence
 *   - every law citation is a hit that search_law returned in this run, with the fixed `why` text,
 *     and exists in the corpus with the same citation text and url
 *   - the recommendation equals decide(assess(evidence)), computed here from the ledger. A model may
 *     choose which checks to run and what to say in its note; the policy owns the decision. The one
 *     allowed difference is escalating a claim the policy would pay when the case's evidence is
 *     incomplete, which is what the playbook does after a failed or skipped check
 *   - the hard constraints hold: a confirmed sanctions hit goes to escalate_human, a referral needs
 *     two independent strong signals
 *   - a model note, if any, is one short plain-text line
 */
import { InvestigationReport, type Evidence, type GuardrailName, type LawCitation, type Recommendation } from "../contracts";
import type { HarnessData } from "./data";
import { MODEL_NOTE_MAX, MODEL_NOTE_PREFIX } from "./model-note";
import { collectNumbers, isSupported, numberTokens, referencesIn } from "./numfmt";
import { checkAction, decide, type Decision } from "./policy";
import { lawCitationFor, missingEvidence, nextStepsFor, summaryFor } from "./report";
import { assess, type Assessment } from "./signals";
import { buildFindings } from "./statements";
import { lookupTool } from "./tools";
import { SearchLawOutput } from "./tools/knowledge";

export interface Issue {
  readonly guardrail: GuardrailName;
  readonly message: string;
}

export interface Verification {
  readonly ok: boolean;
  readonly issues: readonly Issue[];
  readonly findings: { readonly total: number; readonly grounded: number };
  readonly citations: { readonly total: number; readonly valid: number };
}

const grounding = (message: string): Issue => ({ guardrail: "evidence_grounding", message });
const policyIssue = (message: string): Issue => ({ guardrail: "action_policy", message });

function evidenceIssues(evidence: readonly Evidence[]): Issue[] {
  const issues: Issue[] = [];
  const ids = new Set<string>();
  for (const entry of evidence) {
    if (ids.has(entry.id)) issues.push(grounding(`evidence id ${entry.id} appears twice`));
    ids.add(entry.id);
    const tool = lookupTool(entry.tool);
    if (tool === undefined || !tool.output.safeParse(entry.data).success) {
      issues.push(grounding(`${entry.id} is not valid ${entry.tool} output`));
    }
  }
  return issues;
}

/** Problems with one statement, judged against the evidence it cites (or all evidence for a summary). */
export function statementIssues(
  label: string,
  statement: string,
  sources: readonly Evidence[],
  report: { readonly caseId: string; readonly evidence: readonly Evidence[] },
): string[] {
  const problems: string[] = [];
  const known = new Set(report.evidence.map((e) => e.id));
  const dump = JSON.stringify(sources.map((e) => e.data));
  const numbers = sources.flatMap((e) => collectNumbers(e.data));
  for (const token of numberTokens(statement)) {
    if (!isSupported(token, numbers)) problems.push(`${label}: number ${token.raw} is not in the cited evidence`);
  }
  const refs = referencesIn(statement);
  for (const date of refs.dates) if (!dump.includes(date)) problems.push(`${label}: date ${date} is not in the cited evidence`);
  for (const id of refs.ids) if (id !== report.caseId && !dump.includes(id)) problems.push(`${label}: id ${id} is not in the cited evidence`);
  for (const id of refs.evidenceIds) if (!known.has(id)) problems.push(`${label}: ${id} is not an evidence id of this report`);
  return problems;
}

const shapeOf = (f: { severity: string; evidenceIds: readonly string[] }): string => JSON.stringify([f.severity, f.evidenceIds]);

function findingIssues(report: InvestigationReport, a: Assessment): { issues: Issue[]; grounded: number } {
  const byId = new Map(report.evidence.map((e) => [e.id, e]));
  const derived = new Map(buildFindings(a).map((f) => [f.statement, shapeOf(f)]));
  const issues: Issue[] = [];
  let grounded = 0;
  report.findings.forEach((finding, i) => {
    const label = `finding ${i + 1}`;
    const missing = finding.evidenceIds.filter((id) => !byId.has(id));
    const cited = finding.evidenceIds.flatMap((id) => byId.get(id) ?? []);
    const problems = [
      ...missing.map((id) => `${label}: cites ${id}, which is not in the evidence`),
      ...statementIssues(label, finding.statement, cited, report),
      ...(derived.get(finding.statement) === shapeOf(finding) ? [] : [`${label}: is not a statement the evidence supports with that severity and those citations`]),
    ];
    if (problems.length === 0) grounded += 1;
    issues.push(...problems.map(grounding));
  });
  return { issues, grounded };
}

/** Every hit any search_law call in this ledger returned, as the citation the builder would write for it. */
function returnedCitations(evidence: readonly Evidence[]): LawCitation[] {
  return evidence.flatMap((entry) => {
    const parsed = entry.tool === "search_law" ? SearchLawOutput.safeParse(entry.data) : undefined;
    return parsed?.success ? parsed.data.hits.map(lawCitationFor) : [];
  });
}

function citationIssues(report: InvestigationReport, data: Pick<HarnessData, "lawChunk">): { issues: Issue[]; valid: number } {
  const returned = returnedCitations(report.evidence);
  const issues: Issue[] = [];
  let valid = 0;
  const fail = (message: string): void => {
    issues.push({ guardrail: "citation_exists", message });
  };
  for (const cited of report.lawCitations) {
    const chunk = data.lawChunk(cited.chunkId);
    if (chunk === undefined) {
      fail(`law citation ${cited.chunkId} is not in the statute corpus`);
    } else if (chunk.citation !== cited.citation || chunk.url !== cited.url) {
      fail(`law citation ${cited.chunkId} does not match the corpus entry for that id`);
    } else if (returned.some((r) => r.chunkId === cited.chunkId && r.citation === cited.citation && r.url === cited.url && r.why === cited.why)) {
      valid += 1;
    } else if (returned.some((r) => r.chunkId === cited.chunkId)) {
      fail(`law citation ${cited.chunkId} differs from what search_law returned: the explanation is fixed text`);
    } else {
      fail(`law citation ${cited.chunkId} was not returned by search_law in this run`);
    }
  }
  return { issues, valid };
}

function summaryIssues(report: InvestigationReport, a: Assessment, expected: Decision): string[] {
  const problems = statementIssues("summary", report.summary, report.evidence, report);
  if (report.recommendation === expected.recommendation && report.summary !== summaryFor(expected, a)) {
    problems.push("summary: is not the summary the evidence and the policy produce");
  }
  return problems;
}

function noteIssues(limits: readonly string[]): string[] {
  const notes = limits.filter((line) => line.startsWith(MODEL_NOTE_PREFIX));
  const problems = notes.length > 1 ? ["the report has more than one model note"] : [];
  if (notes.some((line) => line.length > MODEL_NOTE_PREFIX.length + MODEL_NOTE_MAX || /[<>]/.test(line))) {
    problems.push("the model note is longer than allowed or is not plain text");
  }
  return problems;
}

/** Escalating what the policy would pay is the one safe deviation, and only for incomplete evidence. */
function isSaferEscalation(recommendation: Recommendation, expected: Decision, a: Assessment): boolean {
  return recommendation === "escalate_human" && expected.recommendation === "pay" && missingEvidence(a).length > 0;
}

function decisionIssues(recommendation: Recommendation, a: Assessment, expected: Decision): Issue[] {
  const hard = checkAction(recommendation, a);
  const issues = hard.ok ? [] : [policyIssue(hard.message)];
  if (recommendation === expected.recommendation || isSaferEscalation(recommendation, expected, a)) return issues;
  issues.push(
    policyIssue(`the policy decision for this evidence is ${expected.recommendation} (rule ${expected.rule}), not ${recommendation}; a model chooses the checks, the policy owns the decision`),
  );
  return issues;
}

export function verifyReport(input: unknown, data: Pick<HarnessData, "lawChunk">): Verification {
  const parsed = InvestigationReport.safeParse(input);
  if (!parsed.success) {
    const paths = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "(root)"))].join(", ");
    return { ok: false, issues: [grounding(`report does not match the report schema: ${paths}`)], findings: { total: 0, grounded: 0 }, citations: { total: 0, valid: 0 } };
  }
  const report = parsed.data;
  const a = assess(report.evidence);
  const expected = decide(a);
  const found = findingIssues(report, a);
  const cited = citationIssues(report, data);
  const issues: Issue[] = [
    ...evidenceIssues(report.evidence),
    ...found.issues,
    ...cited.issues,
    ...summaryIssues(report, a, expected).map(grounding),
    ...noteIssues(report.limits).map(grounding),
    ...decisionIssues(report.recommendation, a, expected),
  ];
  if (report.findings.length === 0 && report.evidence.length > 0) issues.push(grounding("the report has evidence but no findings"));
  if (JSON.stringify(report.nextSteps) !== JSON.stringify(nextStepsFor(report.recommendation, a))) {
    issues.push(grounding("the next steps are not the ones the evidence calls for"));
  }
  return {
    ok: issues.length === 0,
    issues,
    findings: { total: report.findings.length, grounded: found.grounded },
    citations: { total: report.lawCitations.length, valid: cited.valid },
  };
}
