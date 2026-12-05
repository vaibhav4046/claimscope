import { describe, expect, it } from "vitest";
import { cleanQuery } from "./clean-query";

const clean = (fields: Record<string, string>) => cleanQuery(Object.entries(fields)).toString();

describe("cleanQuery", () => {
  it("drops blank fields", () => {
    expect(clean({ q: "", band: "critical", type: "", conformal: "" })).toBe("band=critical");
  });

  it("drops the split and sort the page assumes anyway", () => {
    expect(clean({ split: "test", sort: "risk", order: "desc", band: "high" })).toBe("band=high");
  });

  it("keeps a split or sort that differs from the default", () => {
    expect(clean({ split: "valid", sort: "amount", order: "desc" })).toBe("split=valid&sort=amount");
    expect(clean({ sort: "amount", order: "asc" })).toBe("sort=amount&order=asc");
  });

  it("treats ascending as the natural order for the claim id column", () => {
    expect(clean({ sort: "id", order: "asc" })).toBe("sort=id");
    expect(clean({ sort: "id", order: "desc" })).toBe("sort=id&order=desc");
  });

  it("ignores file fields", () => {
    expect(cleanQuery([["upload", new File(["x"], "x.txt")]]).toString()).toBe("");
  });
});
