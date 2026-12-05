import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportView } from "../components/investigator/ReportView";
import { noteLine } from "../lib/harness/model-note";
import { findCase, loadFixtures, runTraced } from "./fixtures/harness-support";

loadFixtures();

describe("ReportView", () => {
  it("shows the model note in its own labelled block, not among the limits", async () => {
    const { report } = await runTraced(findCase((c) => c.truth.isFraud, "a fraud"));
    const noted = { ...report, limits: [...report.limits, noteLine("Looks routine to me.")] };
    const html = renderToStaticMarkup(createElement(ReportView, { report: noted }));
    expect(html).toContain("Model note, unverified");
    expect(html).toContain("Looks routine to me.");
    expect(html).not.toContain("Model note (unverified)");
    expect(renderToStaticMarkup(createElement(ReportView, { report }))).not.toContain("Model note, unverified");
  });
});
