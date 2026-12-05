import { describe, expect, it } from "vitest";
import { hourLabel, hourSpan, rangeSpan, summariseHeat } from "./heat";

function flatGrid(value: number): number[][] {
  return Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => value));
}

describe("summariseHeat", () => {
  it("finds the busiest and quietest cells", () => {
    const grid = flatGrid(10);
    grid[4][17] = 500;
    grid[1][3] = 1;
    const summary = summariseHeat(grid);
    expect(summary.busiest).toEqual({ day: 4, hour: 17, count: 500 });
    expect(summary.quietest).toEqual({ day: 1, hour: 3, count: 1 });
    expect(summary.max).toBe(500);
  });

  it("counts only Monday to Friday commuting hours in the peak share", () => {
    const grid = flatGrid(1);
    const flat = summariseHeat(grid);
    expect(flat.total).toBe(168);
    expect(flat.commuteShare).toBeCloseTo(35 / 168, 10);
    expect(flat.commuteHoursShare).toBeCloseTo(35 / 168, 10);

    grid[4][17] = 100;
    grid[5][17] = 100;
    const spiked = summariseHeat(grid);
    expect(spiked.commuteShare).toBeCloseTo(134 / 366, 10);
  });

  it("compares weekend small hours with weekday small hours per day", () => {
    const grid = flatGrid(1);
    grid[5][0] = 5;
    grid[5][1] = 5;
    grid[5][2] = 5;
    const summary = summariseHeat(grid);
    expect(summary.smallHoursWeekendRatio).toBeCloseTo(3, 10);
  });

  it("does not divide by zero on an empty grid", () => {
    const summary = summariseHeat(flatGrid(0));
    expect(summary.commuteShare).toBe(0);
    expect(summary.smallHoursWeekendRatio).toBe(0);
  });
});

describe("hourLabel", () => {
  it("pads to two digits", () => {
    expect(hourLabel(7)).toBe("07:00");
    expect(hourLabel(17)).toBe("17:00");
  });
});

describe("hourSpan", () => {
  it("covers the whole hour", () => {
    expect(hourSpan(17)).toBe("17:00 to 17:59");
    expect(hourSpan(0)).toBe("00:00 to 00:59");
  });

  it("spans from the first hour to the end of the last", () => {
    expect(rangeSpan({ from: 7, to: 9 })).toBe("07:00 to 09:59");
    expect(rangeSpan({ from: 15, to: 18 })).toBe("15:00 to 18:59");
  });
});
