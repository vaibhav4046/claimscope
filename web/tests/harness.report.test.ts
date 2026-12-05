import { describe, expect, it } from "vitest";
import type { InvestigationReport } from "../lib/contracts";
import { fmtGbp, fmtNum, fmtPct, isSupported, numberTokens, referencesIn } from "../lib/harness/numfmt";
import { buildReport } from "../lib/harness/report";
import { verifyReport, type Verification } from "../lib/harness/verify";
import { findCase, loadFixtures, runTraced } from "./fixtures/harness-support";

const fixtures = loadFixtures();

async function reportFor(predicate: Parameters<typeof findCase>[0], label: string): Promise<InvestigationReport> {
  return (await runTraced(findCase(predicate, label))).report;
}

const verify = (report: unknown): Verification => verifyReport(report, fixtures.data);
const messages = (v: Verification): string => v.issues.map((i) => `${i.guardrail}: ${i.message}`).join("\n");

function withFinding(report: InvestigationReport, statement: string, evidenceIds: string[]): InvestigationReport {
  return { ...report, findings: [...report.findings, { statement, severity: "high", evidenceIds }] };
}

describe("number formatting and checking", () => {
  it("rounds with one rule shared by the formatters and the checker", () => {
    expect(fmtPct(0.12345)).toBe("12.3%");
    expect(fmtNum(0.8449)).toBe("0.84");
    expect(fmtGbp(12345.6)).toBe("£12,346");
  });

  it("ignores identifiers and dates when reading quantities", () => {
    const tokens = numberTokens("CLM-000123 on 2024-03-01 cites E12 and ukpga-2006-35:s.2 for £1,500 at 61.5%.");
    expect(tokens.map((t) => t.raw)).toEqual(["£1,500", "61.5%"]);
  });

  it("supports a number only at the precision it was written with", () => {
    const [token] = numberTokens("0.84");
    expect(isSupported(token, [0.8449])).toBe(true);
    expect(isSupported(token, [0.86])).toBe(false);
    const [pct] = numberTokens("12.3%");
    expect(isSupported(pct, [0.1234])).toBe(true);
  });

  it("finds dates, claim ids and evidence ids in text", () => {
    expect(referencesIn("E3 and E7 about CLM-000010 on 2024-01-02")).toEqual({
      dates: ["2024-01-02"],
      ids: ["CLM-000010"],
      evidenceIds: ["E3", "E7"],
    });
  });
});

describe("the report builder", () => {
  it("is a pure function: the same input gives the same report", async () => {
    const { report } = await runTraced(fixtures.cases[0]);
    const input = {
      caseId: report.caseId,
      planner: "playbook" as const,
      model: null,
      decision: { recommendation: report.recommendation, rule: 6, reasons: ["no strong signal"] },
      evidence: report.evidence,
      steps: report.steps,
      toolCalls: report.toolCalls,
    };
    expect(buildReport(input)).toEqual(buildReport(input));
  });

  it("always states limits, human approval and next steps", async () => {
    for (const c of fixtures.cases.slice(0, 60)) {
      const { report } = await runTraced(c);
      expect(report.limits.length).toBeGreaterThanOrEqual(2);
      expect(report.requiresHumanApproval).toBe(true);
      expect(report.nextSteps.join(" ")).toMatch(/person|senior handler|investigator|financial crime/i);
    }
  });

  it("cites evidence that exists in every finding", async () => {
    for (const c of fixtures.cases.slice(0, 60)) {
      const { report } = await runTraced(c);
      const ids = new Set(report.evidence.map((e) => e.id));
      for (const finding of report.findings) {
        expect(finding.evidenceIds.length).toBeGreaterThan(0);
        expect(finding.evidenceIds.every((id) => ids.has(id))).toBe(true);
      }
    }
  });

  it("includes extra notes in the limits", async () => {
    const { report } = await runTraced(fixtures.cases[0]);
    const noted = buildReport({
      caseId: report.caseId, planner: "playbook", model: null, evidence: report.evidence, steps: 1, toolCalls: 1,
      decision: { recommendation: "escalate_human", rule: 0, reasons: ["test"] }, notes: ["a deliberate note"],
    });
    expect(noted.limits).toContain("a deliberate note");
  });
});

describe("the verifier", () => {
  it("passes an untouched report, and counts grounded findings and valid citations", async () => {
    const report = await reportFor((c) => c.truth.isFraud && c.ringId !== null, "a ring fraud");
    const verdict = verify(report);
    expect(verdict.ok, messages(verdict)).toBe(true);
    expect(verdict.findings.grounded).toBe(verdict.findings.total);
    expect(verdict.citations.valid).toBe(verdict.citations.total);
  });

  it("catches a number that is not in the cited evidence", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const verdict = verify(withFinding(report, "The model is 97.31% sure.", [report.evidence[0].id]));
    expect(verdict.ok).toBe(false);
    expect(messages(verdict)).toContain("number 97.31% is not in the cited evidence");
    expect(verdict.findings.grounded).toBe(verdict.findings.total - 1);
  });

  it("catches a finding that cites an evidence id that does not exist", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const verdict = verify(withFinding(report, "A ring was found.", ["E99"]));
    expect(verdict.ok).toBe(false);
    expect(messages(verdict)).toContain("cites E99, which is not in the evidence");
  });

  it("catches a date and a claim id that the cited evidence does not contain", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const verdict = verify(withFinding(report, "The loss was on 1999-01-01 and matches CLM-424242.", [report.evidence[0].id]));
    expect(messages(verdict)).toContain("date 1999-01-01 is not in the cited evidence");
    expect(messages(verdict)).toContain("id CLM-424242 is not in the cited evidence");
  });

  it("catches evidence that is not valid output of the tool it names", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const forged = { ...report, evidence: report.evidence.map((e, i) => (i === 1 ? { ...e, data: { probability: 0.99 } } : e)) };
    expect(messages(verify(forged))).toContain(`${report.evidence[1].id} is not valid ${report.evidence[1].tool} output`);
  });

  it("catches a repeated evidence id", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const forged = { ...report, evidence: [...report.evidence, { ...report.evidence[0] }] };
    expect(messages(verify(forged))).toContain("appears twice");
  });

  it("catches a law citation that is not in the corpus, or that was altered", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const invented = { chunkId: "ukpga-1999-1:s.1", citation: "Made Up Act 1999, s.1", url: "https://example.com/x", why: "invented" };
    const missing = verify({ ...report, lawCitations: [invented] });
    expect(messages(missing)).toContain("is not in the statute corpus");
    const chunk = fixtures.data.lawChunk("ukpga-2006-35:s.2");
    expect(chunk).toBeDefined();
    const altered = verify({ ...report, lawCitations: [{ chunkId: "ukpga-2006-35:s.2", citation: "Fraud Act 2006, s.99", url: chunk?.url ?? "", why: "x" }] });
    expect(messages(altered)).toContain("does not match the corpus entry");
    // A real corpus entry is not enough any more: it must also be a hit search_law returned in this run
    // (the old test accepted a real chunk with a free-text reason, which is how an invented section
    // and a GBP figure could be rendered as a verified citation).
    const real = verify({ ...report, lawCitations: [{ chunkId: "ukpga-2006-35:s.2", citation: chunk?.citation ?? "", url: chunk?.url ?? "", why: "x" }] });
    expect(real.citations).toEqual({ total: 1, valid: 0 });
    expect(messages(real)).toContain("was not returned by search_law in this run");
  });

  it("blocks a referral that has fewer than two independent strong signals", async () => {
    const report = await reportFor((c) => c.truth.trap === null && !c.truth.isFraud && c.risk.band === "low", "a low band honest claim");
    const verdict = verify({ ...report, recommendation: "refer_siu" });
    expect(verdict.issues.some((i) => i.guardrail === "action_policy")).toBe(true);
  });

  it("blocks any recommendation other than escalate_human after a confirmed sanctions hit", async () => {
    const hit = {
      ...fixtures.deps,
      screenName: (request: Parameters<typeof fixtures.deps.screenName>[0]) => ({
        request, decision: "hit" as const, topScore: 0.99, thresholds: { review: 0.8, hit: 0.9 },
        matches: [{ entryId: "X1", list: "OFAC" as const, primaryName: request.name, matchedName: request.name, score: 0.99,
          reasons: { nameScore: 0.99, dobMatch: true, countryMatch: true }, programs: ["TEST"] }],
      }),
    };
    const { report } = await runTraced(fixtures.cases[0], { deps: hit as never });
    expect(verify(report).ok, messages(verify(report))).toBe(true);
    const verdict = verify({ ...report, recommendation: "pay" });
    expect(messages(verdict)).toContain("a confirmed sanctions hit must go to escalate_human");
  });

  it("rejects a summary that states a number found nowhere in the evidence", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    const verdict = verify({ ...report, summary: `${report.summary} Loss estimate 8,765,432 pounds.` });
    expect(messages(verdict)).toContain("summary: number 8,765,432 is not in the cited evidence");
  });

  it("rejects reports that break the contract: no approval flag, empty limits, unknown recommendation", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    expect(verify({ ...report, requiresHumanApproval: false }).ok).toBe(false);
    expect(verify({ ...report, limits: [] }).ok).toBe(false);
    expect(verify({ ...report, recommendation: "deny_claim" }).ok).toBe(false);
    expect(verify("not a report").ok).toBe(false);
  });

  it("rejects a report that has evidence but no findings", async () => {
    const report = await reportFor((c) => c.truth.isFraud, "a fraud");
    expect(messages(verify({ ...report, findings: [] }))).toContain("evidence but no findings");
  });
});
