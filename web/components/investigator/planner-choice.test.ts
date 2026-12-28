import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlannerChoice } from "./PlannerChoice";

const render = (llmReady: boolean): string =>
  renderToStaticMarkup(createElement(PlannerChoice, { value: "playbook", onChange: () => undefined, disabled: false, llmReady }));

/** The radio input for a planner, as rendered. */
const radio = (html: string, value: string): string => html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>`))![0];

describe("PlannerChoice", () => {
  it("does not let the reader choose a language model the server does not have", () => {
    const html = render(false);
    expect(radio(html, "llm")).toContain("disabled");
    expect(radio(html, "playbook")).not.toContain("disabled");
    expect(html).toContain("No language model is set up on this server");
  });

  it("offers the language model when one is set up", () => {
    const html = render(true);
    expect(radio(html, "llm")).not.toContain("disabled");
    expect(html).not.toContain("No language model is set up");
  });
});
