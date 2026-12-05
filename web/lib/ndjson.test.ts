import { describe, expect, it } from "vitest";
import { parseJsonLine, splitNdjson } from "./ndjson";

describe("splitNdjson", () => {
  it("returns complete lines and keeps the unfinished tail", () => {
    const step = splitNdjson('{"a":1}\n{"b":2}\n{"c"');
    expect(step.lines).toEqual(['{"a":1}', '{"b":2}']);
    expect(step.rest).toBe('{"c"');
  });

  it("joins a line that arrives in two chunks", () => {
    const first = splitNdjson('{"type":"sta');
    expect(first.lines).toEqual([]);
    const second = splitNdjson(`${first.rest}rt"}\n`);
    expect(second.lines).toEqual(['{"type":"start"}']);
    expect(second.rest).toBe("");
  });

  it("drops blank lines and trims carriage returns", () => {
    const step = splitNdjson('{"a":1}\r\n\r\n\n{"b":2}\n');
    expect(step.lines).toEqual(['{"a":1}', '{"b":2}']);
  });
});

describe("parseJsonLine", () => {
  it("parses valid JSON", () => {
    expect(parseJsonLine('{"x":[1,2]}')).toEqual({ ok: true, value: { x: [1, 2] } });
  });

  it("reports invalid JSON as a value instead of throwing", () => {
    const result = parseJsonLine("{broken");
    expect(result.ok).toBe(false);
  });
});
