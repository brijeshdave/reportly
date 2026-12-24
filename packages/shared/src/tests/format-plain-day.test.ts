// Author: Brijesh Dave <https://github.com/brijeshdave>
// A plain day has no time zone, so it prints the same wherever it is read.
import { afterEach, expect, it } from "vitest";

import { formatDate } from "@/format/dates.js";

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

it.each(["America/Chicago", "UTC", "Asia/Kolkata"])("prints a plain day as itself in %s", (tz) => {
  process.env.TZ = tz;
  expect(formatDate("2026-12-23")).toBe("23-12-2026");
});
