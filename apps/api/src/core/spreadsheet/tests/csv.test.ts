// Author: Brijesh Dave <https://github.com/brijeshdave>
// Reading a CSV the way Excel writes one.
import { expect, it } from "vitest";

import { gridFromCsv } from "@/core/spreadsheet/index.js";

it("keeps a cell typed over several lines in one piece", () => {
  expect(gridFromCsv('\uFEFFName,Notes,Site\r\nA,"one\r\ntwo, ""three""",Kim\r\nB,,\n')).toEqual([
    ["Name", "Notes", "Site"],
    ["A", 'one\ntwo, "three"', "Kim"],
    ["B", null, null],
    [null],
  ]);
});
