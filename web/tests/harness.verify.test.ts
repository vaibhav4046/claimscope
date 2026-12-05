import { describe, expect, it } from "vitest";
import type { InvestigationReport, Recommendation } from "../lib/contracts";
import { foldText, isSupported, numberTokens } from "../lib/harness/numfmt";
import { MODEL_NOTE_MAX, MODEL_NOTE_PREFIX, noteLine, plainNote, splitModelNote } from "../lib/harness/model-note";
import { verifyReport, type Verification } from "../lib/harness/verify";
import { findCase, loadFixtures, runTraced } from "./fixtures/harness-support";

const fixtures = loadFixtures();
const verify = (report: unknown): Verification => verifyReport(report, fixtures.data);
const messages = (v: Verification): string => v.issues.map((i) => `${i.guardrail}: ${i.message}`).join("\n");
const values = (text: string): number[] => numberTokens(text).map((t) => t.value);
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

async function fraudReport(): Promise<InvestigationReport> {
  return (await runTraced(findCase((c) => c.truth.isFraud, "a fraud"))).report;
}

function withFinding(report: InvestigationReport, statement: string): InvestigationReport {
  return { ...report, findings: [...report.findings, { statement, severity: "high", evidenceIds: [report.evidence[0].id] }] };
}

describe("the numeric tripwire reads numbers however they are written", () => {
  it.each([
    ["a currency code glued to digits", "GBP50000", [50000]],
    ["a currency code and a thousands separator", "EUR1,200", [1200]],
    ["a pound sign", "£50000", [50000]],
    ["a letter glued to digits", "p99", [99]],
    ["a letter-digit token inside a sentence", "the x2 multiplier", [2]],
    ["full-width digits", "５０００", [5000]],
    ["full-width digits with a wide dollar sign and comma", "＄５０，０００", [50000]],
    ["a digit run broken by a zero-width space", `5${ZERO_WIDTH_SPACE}000`, [5000]],
    ["a superscript digit", "claims²", [2]],
  ])("finds the number in %s", (_label, text, expected) => {
    expect(values(text)).toEqual(expected);
  });

  it("keeps the percent sign of a full-width percentage", () => {
    expect(numberTokens("５０％").map((t) => [t.value, t.percent])).toEqual([[50, true]]);
  });

  it.each([
    ["fifty thousand", 50000],
    ["twenty-one", 21],
    ["three hundred and five", 305],
    ["two million", 2_000_000],
    ["one thousand", 1000],
    ["zero", 0],
    ["Seventeen", 17],
    ["seven thousand nine hundred and nineteen", 7919],
  ])("reads the spelled-out number %s as %d", (text, expected) => {
    expect(values(`The loss was ${text} pounds.`)).toEqual([expected]);
  });

  it("reads a spelled-out percentage as a percent", () => {
    expect(numberTokens("about fifteen percent").map((t) => [t.value, t.percent])).toEqual([[15, true]]);
  });

  it("does not read ordinary words as numbers", () => {
    const text = "Someone often notes tension. No one knows. One of the claims stands, and the second is a wonder.";
    expect(numberTokens(text)).toEqual([]);
  });

  it("still ignores identifiers, dates and the STATS19 dataset name", () => {
    expect(numberTokens("CLM-000123 on 2024-03-01 cites E12, ukpga-2006-35:s.2 and STATS19.")).toEqual([]);
  });

  it("does not support a number the evidence lacks, however it is written", () => {
    for (const text of ["GBP50000", "p99", "５０００", "fifty thousand"]) {
      const [token] = numberTokens(text);
      expect(isSupported(token, [1234.5]), text).toBe(false);
      expect(isSupported(token, [token.value]), text).toBe(true);
    }
  });

  it("folds compatibility forms and drops invisible characters", () => {
    expect(foldText(`Ａ２${ZERO_WIDTH_SPACE}３`)).toBe("A23");
  });
});

describe("the verifier rejects wording the old digit check let through", () => {
  const cases: Array<[string, string, string]> = [
    ["a currency code glued to digits", "The repair cost GBP7919 was claimed.", "number 7919 is not in the cited evidence"],
    ["a letter-digit token", "The p7919 of the loss is high.", "number 7919 is not in the cited evidence"],
    ["full-width digits", "The loss was ７９１９ pounds.", "number 7919 is not in the cited evidence"],
    ["spelled-out digits", "The loss was seven thousand nine hundred and nineteen pounds.", "number seven thousand nine hundred and nineteen is not in the cited evidence"],
  ];
  it.each(cases)("flags %s", async (_label, statement, message) => {
    const verdict = verify(withFinding(await fraudReport(), statement));
    expect(verdict.ok).toBe(false);
    expect(messages(verdict)).toContain(message);
  });

  it("rejects an invented qualitative finding that contains no number at all", async () => {
    const report = await fraudReport();
    const verdict = verify(withFinding(report, "The claimant has a history of staged accidents."));
    expect(verdict.ok).toBe(false);
    expect(messages(verdict)).toContain("is not a statement the evidence supports");
    expect(verdict.findings.grounded).toBe(verdict.findings.total - 1);
  });

  it("rejects a real finding whose severity or citations were changed", async () => {
    const report = await fraudReport();
    const [first, ...rest] = report.findings;
    const softer = { ...report, findings: [{ ...first, severity: first.severity === "info" ? "high" : "info" }, ...rest] };
    expect(messages(verify(softer))).toContain("finding 1: is not a statement the evidence supports");
    const recited = { ...report, findings: [{ ...first, evidenceIds: [report.evidence.at(-1)?.id ?? "E1"] }, ...rest] };
    expect(verify(recited).findings.grounded).toBeLessThan(report.findings.length);
  });

  it("rejects a summary or next steps that were rewritten", async () => {
    const report = await fraudReport();
    expect(messages(verify({ ...report, summary: `${report.summary} The claimant is a known fraudster.` }))).toContain("is not the summary");
    expect(messages(verify({ ...report, nextSteps: [...report.nextSteps, "Contact the claimant's employer."] }))).toContain("next steps are not the ones");
  });
});

describe("law citations are search_law hits with fixed text", () => {
  async function cited(): Promise<InvestigationReport> {
    for (const c of fixtures.cases) {
      const { report } = await runTraced(c);
      if (report.lawCitations.length > 0) return report;
    }
    throw new Error("no fixture case cites a statute");
  }

  it("accepts the citations the builder wrote from the hits", async () => {
    const report = await cited();
    const verdict = verify(report);
    expect(verdict.ok, messages(verdict)).toBe(true);
    expect(verdict.citations).toEqual({ total: report.lawCitations.length, valid: report.lawCitations.length });
  });

  it("rejects a real corpus entry that search_law did not return in this run, with a free-text why", async () => {
    const report = await cited();
    // Every search_law hit is removed from the ledger, so the corpus entry is real but was never returned.
    const evidence = report.evidence.filter((e) => e.tool !== "search_law");
    const [real] = report.lawCitations;
    const forged = { ...real, why: "Section 99 applies and the fine is GBP50000." };
    expect(fixtures.data.lawChunk(forged.chunkId)).toBeDefined();
    const verdict = verify({ ...report, evidence, lawCitations: [forged] });
    expect(messages(verdict)).toContain(`law citation ${forged.chunkId} was not returned by search_law in this run`);
    expect(verdict.citations).toEqual({ total: 1, valid: 0 });
  });

  it("rejects a returned hit whose explanation was rewritten", async () => {
    const report = await cited();
    const rewritten = report.lawCitations.map((l) => ({ ...l, why: `${l.why} Penalty GBP50000.` }));
    const verdict = verify({ ...report, lawCitations: rewritten });
    expect(messages(verdict)).toContain("the explanation is fixed text");
    expect(verdict.citations.valid).toBe(0);
  });
});

describe("the policy owns the decision", () => {
  const ALL: readonly Recommendation[] = ["pay", "request_info", "refer_siu", "escalate_human"];

  it("rejects every recommendation that differs from the policy's, on every fixture case", async () => {
    const escaped: string[] = [];
    for (const c of fixtures.cases) {
      const { report } = await runTraced(c);
      for (const other of ALL.filter((r) => r !== report.recommendation)) {
        const verdict = verify({ ...report, recommendation: other });
        if (!verdict.issues.some((i) => i.guardrail === "action_policy")) escaped.push(`${c.id}: ${report.recommendation} -> ${other}`);
      }
    }
    expect(escaped).toEqual([]);
  });

  it("names the policy decision and its rule in the rejection", async () => {
    const report = await fraudReport();
    const other = ALL.find((r) => r !== report.recommendation) ?? "pay";
    expect(messages(verify({ ...report, recommendation: other }))).toMatch(/the policy decision for this evidence is \w+ \(rule \d\)/);
  });

  it("accepts the playbook escalating a claim it would pay when a check could not run", async () => {
    const c = findCase((x) => !x.truth.isFraud && x.risk.band === "low" && x.truth.trap === null, "a low band honest claim");
    const down = { ...fixtures.deps, screenName: () => { throw new Error("screening is down"); } };
    const { report } = await runTraced(c, { deps: down as never });
    expect(report.recommendation).toBe("escalate_human");
    expect(verify(report).ok, messages(verify(report))).toBe(true);
    expect(verify({ ...report, recommendation: "request_info" }).ok).toBe(false);
  });
});

describe("the model note", () => {
  it("is plain text on one line and capped", () => {
    const text = plainNote(`<b>bold</b>\n\`code\`\u0007 ${"x".repeat(MODEL_NOTE_MAX * 2)}`);
    expect(text).not.toMatch(/[<>`\n\u0007]/);
    expect(text.length).toBeLessThanOrEqual(MODEL_NOTE_MAX);
    expect(text.endsWith("...")).toBe(true);
    expect(plainNote("\u0007  \n ")).toBe("");
  });

  it("splits out of the limits so the UI can label it", () => {
    expect(splitModelNote(["a", noteLine("hello"), "b"])).toEqual({ limits: ["a", "b"], note: "hello" });
    expect(splitModelNote(["a"])).toEqual({ limits: ["a"], note: undefined });
  });

  it("is checked by the verifier: one note, plain text, within the cap", async () => {
    const report = await fraudReport();
    expect(verify({ ...report, limits: [...report.limits, noteLine("Looks routine.")] }).ok).toBe(true);
    expect(messages(verify({ ...report, limits: [...report.limits, noteLine("a"), noteLine("b")] }))).toContain("more than one model note");
    expect(messages(verify({ ...report, limits: [...report.limits, noteLine("<img src=x>")] }))).toContain("not plain text");
    expect(messages(verify({ ...report, limits: [...report.limits, `${MODEL_NOTE_PREFIX}${"y".repeat(MODEL_NOTE_MAX + 1)}`] }))).toContain("longer than allowed");
  });
});
