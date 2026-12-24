// Author: Brijesh Dave <https://github.com/brijeshdave>
// Days, midnights and links that overlap.
import type { IspState } from "@reportly/shared";
import { describe, expect, it } from "vitest";

import { outageSpans, siteStretches, stretches, totalsOf } from "@/features/isp/timeline.js";

const at = (hour: number, day = 2) => new Date(Date.UTC(2026, 11, day, hour));
const point = (state: IspState, hour: number, day = 2) => ({ state, at: at(hour, day) });
const HOUR = 3600;

describe("day totals", () => {
  it("knows nothing before the first signal", () => {
    expect(totalsOf(stretches([point("up", 6)], at(0), at(24)))).toEqual({
      upSeconds: 18 * HOUR,
      downSeconds: 0,
      unknownSeconds: 6 * HOUR,
      outages: 0,
      longestSeconds: 0,
    });
  });

  it("splits an outage across midnight, and counts it on the day it began", () => {
    const points = [point("up", 0, 1), point("down", 22, 1), point("up", 3)];
    const first = totalsOf(stretches(points, at(0, 1), at(24, 1)));
    const second = totalsOf(stretches(points, at(0), at(24)));
    expect(first).toMatchObject({ downSeconds: 2 * HOUR, outages: 1 });
    expect(second).toMatchObject({ downSeconds: 3 * HOUR, upSeconds: 21 * HOUR, outages: 0 });
  });

  it("counts one that begins exactly at midnight on the new day", () => {
    const points = [point("up", 0, 1), point("down", 0), point("up", 1)];
    expect(totalsOf(stretches(points, at(0, 1), at(24, 1))).outages).toBe(0);
    expect(totalsOf(stretches(points, at(0), at(24))).outages).toBe(1);
  });

  it("always adds up to the whole window", () => {
    const points = [point("down", 5), point("down", 6), point("up", 7), point("unknown", 20)];
    const t = totalsOf(stretches(points, at(0), at(24)));
    expect(t.upSeconds + t.downSeconds + t.unknownSeconds).toBe(24 * HOUR);
    expect(t.longestSeconds).toBe(2 * HOUR);
  });
});

it("finds outages, leaving the last open", () => {
  expect(
    outageSpans([point("down", 1), point("down", 2), point("up", 3), point("down", 9)]),
  ).toEqual([
    { startedAt: at(1), endedAt: at(3) },
    { startedAt: at(9), endedAt: null },
  ]);
});

it("has a site down only while every watched link is", () => {
  const a = stretches([point("up", 0), point("down", 4), point("up", 10)], at(0), at(24));
  const b = stretches([point("up", 0), point("down", 8), point("up", 12)], at(0), at(24));
  const never = stretches([], at(0), at(24));
  expect(totalsOf(siteStretches([a, b, never]))).toMatchObject({
    downSeconds: 2 * HOUR,
    upSeconds: 22 * HOUR,
    outages: 1,
  });
});
