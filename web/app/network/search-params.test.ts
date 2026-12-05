import { describe, expect, it } from "vitest";
import { DEFAULT_STATE, networkHref, nextSortState, paginate, parseNetworkParams, sortRings } from "./search-params";

describe("parseNetworkParams", () => {
  it("returns the defaults for an empty query", () => {
    expect(parseNetworkParams({})).toEqual(DEFAULT_STATE);
  });

  it("reads valid values", () => {
    expect(parseNetworkParams({ sort: "size", dir: "asc", page: "3", ring: "RING-0007" })).toEqual({
      sort: "size",
      dir: "asc",
      page: 3,
      ring: "RING-0007",
    });
  });

  it("falls back to the defaults on junk, one field at a time", () => {
    expect(parseNetworkParams({ sort: "amount", dir: "sideways", page: "abc", ring: "RING-7" })).toEqual(DEFAULT_STATE);
    expect(parseNetworkParams({ sort: "size", dir: "up", page: "2" })).toEqual({
      ...DEFAULT_STATE,
      sort: "size",
      page: 2,
    });
  });

  it.each(["0", "-1", "1.5", "1e3", " 2", "2 ", "007", "9999999999", ""])("rejects page %j", (page) => {
    expect(parseNetworkParams({ page }).page).toBe(1);
  });

  it("rejects ring ids that are not exactly RING plus four digits", () => {
    for (const ring of ["ring-0001", "RING-00001", "RING-0001 ", "RING-0001; drop", "<script>", "../etc"]) {
      expect(parseNetworkParams({ ring }).ring).toBeNull();
    }
  });

  it("uses the first value when a parameter is repeated, and ignores undefined", () => {
    expect(parseNetworkParams({ sort: ["size", "score"], page: ["4", "9"], ring: undefined })).toEqual({
      ...DEFAULT_STATE,
      sort: "size",
      page: 4,
    });
  });
});

describe("networkHref", () => {
  it("is the bare path for the default state", () => {
    expect(networkHref(DEFAULT_STATE)).toBe("/network");
  });

  it("includes only what differs from the defaults", () => {
    expect(networkHref({ sort: "size", dir: "desc", page: 1, ring: null })).toBe("/network?sort=size");
    expect(networkHref({ sort: "score", dir: "asc", page: 2, ring: "RING-0003" })).toBe(
      "/network?dir=asc&page=2&ring=RING-0003",
    );
  });

  it("appends a hash for the detail panel", () => {
    expect(networkHref({ ...DEFAULT_STATE, ring: "RING-0001" }, "ring-detail")).toBe("/network?ring=RING-0001#ring-detail");
  });

  it("round-trips through the parser", () => {
    const state = { sort: "size", dir: "asc", page: 12, ring: "RING-0042" } as const;
    const query = Object.fromEntries(new URL(networkHref(state), "http://x").searchParams);
    expect(parseNetworkParams(query)).toEqual(state);
  });
});

describe("nextSortState", () => {
  it("flips direction on the same column and returns to page one", () => {
    expect(nextSortState({ ...DEFAULT_STATE, page: 4 }, "score")).toEqual({ ...DEFAULT_STATE, dir: "asc", page: 1 });
    expect(nextSortState({ ...DEFAULT_STATE, dir: "asc" }, "score").dir).toBe("desc");
  });

  it("starts a new column high to low and keeps the selected ring", () => {
    const next = nextSortState({ ...DEFAULT_STATE, dir: "asc", ring: "RING-0002" }, "size");
    expect(next).toEqual({ sort: "size", dir: "desc", page: 1, ring: "RING-0002" });
  });
});

describe("sortRings", () => {
  const rings = [
    { id: "RING-0003", score: 0.5, size: 4 },
    { id: "RING-0001", score: 0.9, size: 4 },
    { id: "RING-0002", score: 0.5, size: 9 },
  ];

  it("sorts by score high to low and breaks ties by id", () => {
    expect(sortRings(rings, "score", "desc").map((r) => r.id)).toEqual(["RING-0001", "RING-0002", "RING-0003"]);
  });

  it("sorts by size low to high and breaks ties by id", () => {
    expect(sortRings(rings, "size", "asc").map((r) => r.id)).toEqual(["RING-0001", "RING-0003", "RING-0002"]);
  });

  it("does not change the input", () => {
    const before = rings.map((r) => r.id);
    sortRings(rings, "size", "desc");
    expect(rings.map((r) => r.id)).toEqual(before);
  });
});

describe("paginate", () => {
  const items = Array.from({ length: 60 }, (_, i) => i + 1);

  it("cuts 25 per page", () => {
    const page = paginate(items, 1);
    expect(page.items).toHaveLength(25);
    expect([page.from, page.to, page.totalPages, page.total]).toEqual([1, 25, 3, 60]);
  });

  it("returns the short last page", () => {
    const page = paginate(items, 3);
    expect(page.items).toEqual(items.slice(50));
    expect([page.from, page.to]).toEqual([51, 60]);
  });

  it("clamps a page past the end to the last page", () => {
    expect(paginate(items, 99).page).toBe(3);
  });

  it("handles an empty list", () => {
    expect(paginate([], 1)).toEqual({ items: [], page: 1, totalPages: 1, total: 0, from: 0, to: 0 });
  });
});
