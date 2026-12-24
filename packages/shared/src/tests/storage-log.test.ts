// Author: Brijesh Dave <https://github.com/brijeshdave>
// The arithmetic behind the storage figures and the forecast.
import { describe, expect, it } from "vitest";

import {
  createVolumeSchema,
  daysToFull,
  formatStorage,
  storageGrowth,
  storageLevel,
} from "@/entities/storage-log.js";

const line = (...used: number[]) =>
  used.map((usedGb, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, usedGb }));

describe("storageGrowth", () => {
  it("finds a steady pace", () => {
    expect(storageGrowth(line(100, 102, 104, 106, 108, 110, 112, 114))).toBeCloseTo(2);
  });
  it("says nothing before a week of readings, or from two of them", () => {
    expect(storageGrowth([])).toBeNull();
    expect(storageGrowth(line(1, 2, 3, 4, 5, 6, 7))).toBeNull();
    expect(
      storageGrowth([
        { day: "2026-12-01", usedGb: 1 },
        { day: "2026-12-20", usedGb: 9 },
      ]),
    ).toBeNull();
  });
  it("leaves out what is older than the window", () => {
    const old = [{ day: "2026-01-01", usedGb: 9000 }];
    expect(storageGrowth([...old, ...line(10, 11, 12, 13, 14, 15, 16, 17)])).toBeCloseTo(1);
  });
});

it("forecasts whole days, and only for a volume that is filling up", () => {
  expect(daysToFull(900, 1000, 3)).toBe(33);
  expect(daysToFull(900, 1000, -3)).toBeNull();
  expect(daysToFull(900, 1000, 0)).toBeNull();
  expect(daysToFull(900, 1000, null)).toBeNull();
  expect(daysToFull(1000, 1000, null)).toBe(0);
});

it("is at a level from the limit itself", () => {
  const limits = { warnPercent: 80, criticalPercent: 90 };
  expect([79.9, 80, 89.9, 90].map((p) => storageLevel(p, limits))).toEqual([
    "ok",
    "warning",
    "warning",
    "critical",
  ]);
});

it("reads a size in the unit it is known by", () => {
  expect([0, 512.25, 1024, 10_752, -2048].map(formatStorage)).toEqual([
    "0 GB",
    "512.3 GB",
    "1 TB",
    "10.5 TB",
    "-2 TB",
  ]);
});

it("refuses a critical limit at or under the warning", () => {
  const made = createVolumeSchema.safeParse({
    deviceId: "11111111-1111-1111-1111-111111111111",
    name: "Volume 1",
    capacityGb: 100,
    unit: "GB",
    warnPercent: 90,
    criticalPercent: 90,
  });
  expect(made.error?.issues[0]?.path).toEqual(["criticalPercent"]);
});
