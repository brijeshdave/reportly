// Author: Brijesh Dave <https://github.com/brijeshdave>
// The arithmetic behind every print log figure.
import { describe, expect, it } from "vitest";

import { expectedDays, isoWeekday, printsByDay } from "@/entities/print-log.js";

const daily = (logDay: string, pages: number, source = "daily") => ({ logDay, pages, source });
const other = (pages: number, source = "removal") => ({ logDay: null, pages, source });

describe("printsByDay", () => {
  it("has no pages for the first reading, then the difference", () => {
    expect(printsByDay([daily("2026-12-01", 1000), daily("2026-12-02", 1250)])).toEqual([
      { day: "2026-12-01", counter: 1000, pages: null, days: null },
      { day: "2026-12-02", counter: 1250, pages: 250, days: 1 },
    ]);
  });

  it("says how many days a reading covers after some were missed", () => {
    const [, second] = printsByDay([daily("2026-12-01", 100), daily("2026-12-04", 400)]);
    expect(second).toMatchObject({ pages: 300, days: 3 });
  });

  it("does not count the step onto a reset, and carries on from it", () => {
    const rows = printsByDay([
      daily("2026-12-01", 90_000),
      daily("2026-12-02", 10, "reset"),
      daily("2026-12-03", 60),
    ]);
    expect(rows.map((r) => r.pages)).toEqual([null, null, 50]);
  });

  it("steps through a reset recorded between two daily readings", () => {
    const rows = printsByDay([
      daily("2026-12-01", 500),
      other(520),
      other(0, "reset"),
      daily("2026-12-02", 30),
    ]);
    expect(rows[1]).toMatchObject({ pages: 50, days: 1 });
  });

  it("counts a day with no printing as nought, not as unknown", () => {
    expect(printsByDay([daily("2026-12-01", 5), daily("2026-12-02", 5)])[1]?.pages).toBe(0);
  });
});

describe("expectedDays", () => {
  it("leaves out the days a company does not work", () => {
    // 2026-12-06 is a Sunday.
    expect(isoWeekday("2026-12-06")).toBe(7);
    expect(expectedDays("2026-12-05", "2026-12-07", [1, 2, 3, 4, 5, 6])).toEqual([
      "2026-12-05",
      "2026-12-07",
    ]);
    expect(expectedDays("2026-12-07", "2026-12-05", [1, 2, 3])).toEqual([]);
  });
});
