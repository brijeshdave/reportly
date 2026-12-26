// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every report has a ready-made entry on the Reports page. Without one it can only be
// reached by somebody who may build reports, which looks exactly like it not existing.
import { REPORT_SOURCES } from "@reportly/shared";
import { expect, it } from "vitest";

import { SYSTEM_REPORT_VIEWS } from "@/core/db/seed/index.js";

it("ships a ready-made report for every source, each under its own name", () => {
  const shipped = new Set(SYSTEM_REPORT_VIEWS.map((view) => view.definition.source));
  expect(REPORT_SOURCES.filter((source) => !shipped.has(source))).toEqual([]);
  // A seed finds the one to update by its name.
  const names = SYSTEM_REPORT_VIEWS.map((view) => view.name);
  expect(new Set(names).size).toBe(names.length);
});
