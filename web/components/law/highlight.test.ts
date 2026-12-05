import { describe, expect, it } from "vitest";
import { highlightSnippet } from "./highlight";

function marked(snippet: string, terms: string[]): string[] {
  return highlightSnippet(snippet, terms)
    .filter((segment) => segment.match)
    .map((segment) => segment.text);
}

describe("highlightSnippet", () => {
  it("always joins back into the exact input", () => {
    const snippet =
      "A person is in breach of this section if he (a) dishonestly makes a false representation, and (b) intends...";
    const runs = highlightSnippet(snippet, ["dishonestli", "fals", "represent", "intend"]);
    expect(runs.map((run) => run.text).join("")).toBe(snippet);
  });

  it("returns one plain run when there are no terms, and nothing for empty text", () => {
    expect(highlightSnippet("A false claim", [])).toEqual([{ text: "A false claim", match: false }]);
    expect(highlightSnippet("A false claim", ["", "  "])).toEqual([{ text: "A false claim", match: false }]);
    expect(highlightSnippet("", ["fals"])).toEqual([]);
  });

  it("marks whole-word matches regardless of case and keeps the original casing", () => {
    expect(marked("FRAUD by false representation", ["fraud"])).toEqual(["FRAUD"]);
  });

  it("marks words that start with a stem", () => {
    expect(marked("false representations made", ["fals", "represent"])).toEqual(["false representations"]);
  });

  it("copes with the stemmer's y to i rewrite", () => {
    expect(marked("acting dishonestly here", ["dishonestli"])).toEqual(["dishonestly"]);
  });

  it("joins neighbouring matches across one space but not across other words", () => {
    expect(marked("make a false representation", ["fals", "represent"])).toEqual(["false representation"]);
    expect(marked("false and representation", ["fals", "represent"])).toEqual(["false", "representation"]);
  });

  it("does not mark a stem found in the middle of a word", () => {
    expect(marked("an exact match", ["act"])).toEqual([]);
  });

  it("lets a very short stem gain only a plural s", () => {
    expect(marked("an action under the act", ["act"])).toEqual(["act"]);
    expect(marked("the acts and an action", ["act"])).toEqual(["acts"]);
  });

  it("requires two-letter terms to equal the word", () => {
    expect(marked("an aim of the aid", ["ai"])).toEqual([]);
    expect(marked("an ai tool", ["ai"])).toEqual(["ai"]);
  });

  it("does not stretch a stem across a long unrelated ending", () => {
    expect(marked("falsification of accounts", ["fals"])).toEqual([]);
  });

  it("keeps punctuation unmarked and handles non-ASCII letters", () => {
    expect(highlightSnippet("fraud, (see s.2)", ["fraud"])).toEqual([
      { text: "fraud", match: true },
      { text: ", (see s.2)", match: false },
    ]);
    expect(marked("café fraud", ["fraud"])).toEqual(["fraud"]);
  });
});
