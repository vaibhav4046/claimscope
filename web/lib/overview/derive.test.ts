import { describe, expect, it } from "vitest";
import {
  STALE_AFTER_DAYS,
  formatYearRange,
  listFreshness,
  summariseHexes,
  summariseSpeed,
  summariseTail,
  summariseYears,
} from "./derive";

describe("formatYearRange", () => {
  it("joins the first and last year", () => {
    expect(formatYearRange([2022, 2021, 2024, 2023])).toBe("2021 to 2024");
    expect(formatYearRange([2024])).toBe("2024");
  });
});

describe("summariseHexes", () => {
  it("reports cells, median and the share held by the densest percent", () => {
    const hexes = [
      { lon: 0, lat: 0, count: 700 },
      ...Array.from({ length: 99 }, (_, index) => ({ lon: index, lat: 1, count: 3 })),
    ];
    const summary = summariseHexes(hexes);
    expect(summary.cells).toBe(100);
    expect(summary.collisions).toBe(997);
    expect(summary.maxCount).toBe(700);
    expect(summary.medianCount).toBe(3);
    expect(summary.topOnePercentShare).toBeCloseTo(700 / 997, 10);
  });
});

describe("summariseSpeed", () => {
  const rows = [
    { speedLimit: 20, collisions: 100, killedOrSeriousShare: 0.2 },
    { speedLimit: 30, collisions: 700, killedOrSeriousShare: 0.22 },
    { speedLimit: 60, collisions: 200, killedOrSeriousShare: 0.4 },
  ];

  it("finds the worst, mildest and commonest limits", () => {
    const summary = summariseSpeed(rows);
    expect(summary?.worst.speedLimit).toBe(60);
    expect(summary?.mildest.speedLimit).toBe(20);
    expect(summary?.commonest.speedLimit).toBe(30);
    expect(summary?.ratio).toBeCloseTo(2, 10);
    expect(summary?.commonestShareOfCollisions).toBeCloseTo(0.7, 10);
  });

  it("returns nothing for no rows", () => {
    expect(summariseSpeed([])).toBeUndefined();
  });
});

describe("summariseTail", () => {
  const rows = [
    { casualties: 0, vehicles: 550, share: 0.55 },
    { casualties: 1, vehicles: 350, share: 0.35 },
    { casualties: 2, vehicles: 80, share: 0.08 },
    { casualties: 3, vehicles: 15, share: 0.015 },
    { casualties: 4, vehicles: 4, share: 0.004 },
    { casualties: 5, vehicles: 1, share: 0.001 },
  ];

  it("starts the tail where it first drops under one car in a hundred", () => {
    const summary = summariseTail(rows);
    expect(summary?.fromCasualties).toBe(4);
    expect(summary?.tailShare).toBeCloseTo(0.005, 10);
    expect(summary?.oneIn).toBe(200);
    expect(summary?.noCasualtyShare).toBe(0.55);
  });

  it("falls back to the largest count when the tail never gets thin", () => {
    const heavy = [
      { casualties: 0, vehicles: 1, share: 0.4 },
      { casualties: 1, vehicles: 1, share: 0.3 },
      { casualties: 2, vehicles: 1, share: 0.3 },
    ];
    expect(summariseTail(heavy)?.fromCasualties).toBe(2);
    expect(summariseTail([])).toBeUndefined();
  });
});

describe("summariseYears", () => {
  it("sorts by year, adds severity and counts leap days", () => {
    const summary = summariseYears([
      { year: 2024, fatal: 10, serious: 90, slight: 400 },
      { year: 2023, fatal: 20, serious: 80, slight: 300 },
    ]);
    expect(summary.lines.map((line) => line.year)).toEqual([2023, 2024]);
    expect(summary.total).toBe(900);
    expect(summary.fatal).toBe(30);
    expect(summary.killedOrSeriousShare).toBeCloseTo(200 / 900, 10);
    expect(summary.days).toBe(365 + 366);
    expect(summary.perDay).toBeCloseTo(900 / 731, 10);
    expect(summary.lines[0].killedOrSeriousShare).toBeCloseTo(100 / 400, 10);
  });
});

describe("listFreshness", () => {
  const builtAt = "2026-12-05T04:47:56Z";

  it("counts whole days between the as-of date and the build", () => {
    expect(listFreshness("2026-12-02", builtAt)).toEqual({ days: 3, stale: false });
  });

  it("calls a list stale only past the threshold", () => {
    expect(listFreshness("2026-11-21", builtAt).stale).toBe(false);
    expect(listFreshness("2026-11-20", builtAt).days).toBe(15);
    expect(listFreshness("2026-11-20", builtAt).stale).toBe(true);
    expect(STALE_AFTER_DAYS).toBe(14);
  });

  it("treats an as-of date after the build as zero days old", () => {
    expect(listFreshness("2026-12-09", builtAt).days).toBe(0);
  });
});
