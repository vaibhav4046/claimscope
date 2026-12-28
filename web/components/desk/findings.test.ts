import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelMetrics } from "@/lib/contracts";
import { formatPercent } from "@/lib/format";
import { QualityReport } from "@/lib/quality/report";
import { Findings } from "./Findings";

/** The front page's three headline results, checked against the stored files they claim to quote. */
const data = (file: string): unknown => JSON.parse(readFileSync(join(__dirname, "../../data", file), "utf8"));
const metrics = ModelMetrics.parse(data("metrics_model.json"));
const quality = QualityReport.parse(data("quality.json"));
const page = renderToStaticMarkup(createElement(Findings, { metrics, quality }));

const recallAt5 = (name: string): string => formatPercent(metrics.models.find((m) => m.name === name)!.top.find((t) => t.topPct === 5)!.recall);
const unseen = metrics.holdout.map((row) => row.recall.lightgbm!);

describe("Findings", () => {
  it("says the claims are simulated and the fraud was planted", () => {
    expect(page).toContain("simulated");
    expect(page).toContain("planted");
  });

  it("quotes how much planted fraud the score and the rules reach, from the model metrics", () => {
    expect(page).toContain(recallAt5("lightgbm"));
    expect(page).toContain(recallAt5("rules"));
    expect(page).toContain(metrics.dataset.splits.test.n.toLocaleString("en-GB"));
  });

  it("states the weakness on unseen fraud patterns as the measured range", () => {
    expect(page).toContain(formatPercent(Math.min(...unseen)));
    expect(page).toContain(formatPercent(Math.max(...unseen)));
  });

  it("does not hide that the score alone refers more fraud than the investigator", () => {
    expect(page).toContain(formatPercent(quality.harness.system.referralRecall.value));
    expect(page).toContain(formatPercent(quality.harness.baseline.referralRecall.value));
  });

  it("keeps the model result when no eval gate report is stored", () => {
    const bare = renderToStaticMarkup(createElement(Findings, { metrics, quality: null }));
    expect(bare).toContain(recallAt5("lightgbm"));
    expect(bare).not.toContain("score alone");
  });
});
