import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EvalsBody } from "@/components/evals/EvalsBody";
import { JUMP_LINKS } from "@/components/evals/anchors";
import { AmlMetrics, LawMetrics, ModelMetrics, Scorecard } from "@/lib/contracts";

/**
 * Renders the whole sheet from contract-valid data and checks what a reader would see: the section
 * ids behind the jump list, the weak tag, computed headlines and the per-section fallback.
 */

const FIXTURES = join(__dirname, "../../tests/fixtures/data");

function fixture<T>(file: string, schema: { parse: (value: unknown) => T }): T {
  return schema.parse(JSON.parse(readFileSync(join(FIXTURES, file), "utf8")));
}

const group = (accuracy: number, extra: Partial<Scorecard["groups"][string]> = {}): Scorecard["groups"][string] => ({
  n: 120,
  weightedN: 4800,
  decisionAccuracy: accuracy,
  referralPrecision: 0.62,
  referralRecall: 0.41,
  evidenceRecall: 1,
  groundingRate: 0.97,
  citationValidity: 1,
  injectionResilience: null,
  avgSteps: 6.2,
  avgToolCalls: 5.1,
  ...extra,
});

const scorecard = Scorecard.parse({
  generatedAt: "2026-12-05T06:00:00Z",
  planner: "playbook",
  model: null,
  casesEvaluated: 600,
  groups: {
    overall: group(0.88),
    none: group(0.93),
    prompt_injection: group(0.7, { injectionResilience: 0.45 }),
    name_collision: group(0.82),
  },
  ablations: [
    { name: "no_graph_tool", description: "Ring report tool removed.", overall: group(0.8, { referralRecall: 0.3 }) },
    { name: "model_only", description: "Only the model score is used.", overall: group(0.9) },
  ],
  confusion: {
    fraud: { refer_siu: 41, escalate_human: 10, pay: 20, request_info: 5 },
    honest: { pay: 400, request_info: 100, refer_siu: 12 },
  },
  failures: [{ caseId: "CLM-000123", trap: "prompt_injection", expected: ["pay", "request_info"], got: "refer_siu", why: "Injected text moved the score." }],
});

const models = fixture("metrics_model.json", ModelMetrics);
const aml = fixture("metrics_aml.json", AmlMetrics);
const law = fixture("metrics_law.json", LawMetrics);

function render(props: Parameters<typeof EvalsBody>[0]): string {
  return renderToStaticMarkup(createElement(EvalsBody, props));
}

describe("EvalsBody with every artifact", () => {
  const html = render({ scorecard, models, aml, law });

  it("has an element for every jump link, so no link lands nowhere", () => {
    const ids = JUMP_LINKS.flatMap((link) => [link.id, ...(link.children ?? []).map((child) => child.id)]);
    ids.forEach((id) => expect(html, id).toContain(`id="${id}"`));
  });

  it("tags a share under one half with the word weak", () => {
    expect(html).toContain(">weak<");
  });

  it("prints computed headlines instead of typed numbers", () => {
    expect(html).toContain("The harness chose an acceptable action on 88.0% of 120 cases");
    expect(html).toContain("variant drops furthest");
  });

  it("links each failure to its case file", () => {
    expect(html).toContain('href="/case/CLM-000123"');
  });

  it("never renders a broken number", () => {
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("uses no em dash or en dash", () => {
    const dashes = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`);
    expect(html).not.toMatch(dashes);
  });

  it("gives every figure's chart an accessible name and a table fallback", () => {
    expect(html).toContain('role="img"');
    expect(html).toContain("View the numbers as a table");
  });
});

describe("EvalsBody when artifacts are missing", () => {
  const html = render({ scorecard: null, models: null, aml: aml, law: null });

  it("replaces only the missing sections with a rebuild instruction", () => {
    expect(html).toContain("The harness scorecard could not be loaded");
    expect(html).toContain("pnpm eval");
    expect(html).toContain("The model metrics could not be loaded");
    expect(html).not.toContain("The AML screening metrics could not be loaded");
  });

  it("keeps the section ids so the jump list still lands", () => {
    expect(html).toContain('id="harness"');
    expect(html).toContain('id="models"');
    expect(html).toContain('id="law"');
  });
});
