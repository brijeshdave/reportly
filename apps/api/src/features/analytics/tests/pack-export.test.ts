// Author: Brijesh Dave <https://github.com/brijeshdave>
// The pack as a file: the figures survive every format, and the names do not.
import { type ManagementPack, PACK_EXPORT_FORMATS } from "@reportly/shared";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { gridFromCsv } from "@/core/spreadsheet/index.js";
import { toDocument, writeDocument } from "@/features/analytics/pack-export.js";

const window = { from: "2026-11-01T00:00:00.000Z", to: "2026-11-30T23:59:59.999Z", hours: 720 };
const series = (key: string, points: [string, number][]) => ({
  key,
  title: key,
  description: `About ${key}`,
  unit: "pts",
  points: points.map(([label, value]) => ({ label, value })),
});
const pack = {
  window,
  previousWindow: window,
  companyName: "Acme",
  periodLabel: "November 2026",
  indicators: [
    {
      key: "issues",
      label: "Issues",
      value: 4,
      unit: "",
      previous: 5,
      changePct: -20,
      higherIsBetter: false,
      hint: "Raised.",
    },
    {
      key: "mttr",
      label: "Time to resolve",
      value: null,
      unit: "h",
      previous: null,
      changePct: null,
      higherIsBetter: false,
      hint: "Median.",
    },
  ],
  sections: [
    {
      section: "people",
      title: "People",
      series: [
        series("points", [
          ["Asha Rao", 9],
          ["Vikram Shah", 4],
        ]),
        series("tasks", [
          ["Vikram Shah", 3],
          ["Asha Rao", 1],
        ]),
      ],
    },
    {
      section: "end_users",
      title: "End users",
      series: [series("helped", [["Meena Iyer", 2]])],
      table: {
        title: "Who needed the most help",
        columns: ["End user", "Employee no.", "Department", "Entries"],
        rows: [["Meena Iyer", "EMP-778", "Accounts", "2"]],
      },
    },
    {
      section: "activity",
      title: "Filed",
      series: [
        series("category", [
          ["=cmd|x", 1],
          ["A|B", 2],
        ]),
      ],
    },
  ],
  sites: [
    {
      site: "Kim",
      issues: 4,
      resolved: 1,
      open: 3,
      downtimeHours: 2.5,
      tasks: 0,
      routines: 0,
      services: {},
    },
  ],
  serviceKinds: [],
} as unknown as ManagementPack;

const options = { leaveOut: [], names: false, site: null, department: null };
const text = async (body: string | Buffer) => {
  if (typeof body === "string") return body;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(body as never);
  return JSON.stringify(book.worksheets.map((s) => [s.name, s.getSheetValues()]));
};

describe("the pack as a file", () => {
  it.each(PACK_EXPORT_FORMATS)("holds nobody's name or staff number as %s", async (format) => {
    const written = await text((await writeDocument(toDocument(pack, options), format)).body);
    expect(written).toContain("Person 1");
    expect(written).toContain("Kim");
    for (const secret of ["Asha", "Vikram", "Meena", "EMP-778"]) {
      expect(written).not.toContain(secret);
    }
  });

  it("gives a person the same number everywhere", () => {
    const [people] = toDocument(pack, options).sections;
    expect(people!.figures[0]!.points.map((p) => p.label)).toEqual(["Person 1", "Person 2"]);
    expect(people!.figures[1]!.points.map((p) => p.label)).toEqual(["Person 2", "Person 1"]);
  });

  it("keeps names when asked to", () => {
    const doc = toDocument(pack, { ...options, names: true });
    expect(doc.sections[1]!.tables[0]!.rows[0]).toEqual(["Meena Iyer", "EMP-778", "Accounts", "2"]);
  });

  it("leaves an unmeasured figure empty, and a fall negative", async () => {
    const doc = toDocument(pack, options);
    expect(doc.headline[1]).toMatchObject({ value: null, previous: null });
    const grid = gridFromCsv((await writeDocument(doc, "csv")).body as string);
    const row = (name: string) => grid.find((r) => r[0] === "Headline" && r[1] === name)!;
    expect(row("Issues").slice(3, 8)).toEqual(["4", null, "5", "-20", "lower"]);
    expect(row("Time to resolve")[3]).toBeNull();
  });

  it("disarms a formula in a CSV and a bar in Markdown", async () => {
    const doc = toDocument(pack, options);
    expect((await writeDocument(doc, "csv")).body).toContain("'=cmd|x");
    expect((await writeDocument(doc, "md")).body).toContain("| A\\|B | 2 |");
  });

  it("leaves out what was unticked, and a section with nothing left", () => {
    const doc = toDocument(pack, {
      ...options,
      leaveOut: ["mttr", "points", "tasks", "table-end_users", "sites"],
    });
    expect(doc.headline.map((h) => h.name)).toEqual(["Issues"]);
    expect(doc.sections.map((s) => s.title)).toEqual(["End users", "Filed"]);
    expect(doc.sections[0]!.tables).toEqual([]);
  });
});
