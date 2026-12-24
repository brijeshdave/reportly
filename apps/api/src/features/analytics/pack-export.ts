// Author: Brijesh Dave <https://github.com/brijeshdave>
// The management pack as a file for another tool, usually an AI asked to write slides.
//
// Built from the very pack the screen shows and never from a query of its own, so the
// two cannot disagree. Every figure carries its unit, the period before and what it
// means, and one that was not measured is empty and said to be, so nothing has to be
// guessed at the other end.
import {
  type ManagementPack,
  PACK_PEOPLE_SECTIONS,
  type PackExportFormat,
  type PackSectionData,
  packPartKeys,
} from "@reportly/shared";
import ExcelJS from "exceljs";

import { csvCell } from "@/lib/csv.js";

type Cell = string | number | null;
interface Table {
  title: string;
  columns: string[];
  rows: Cell[][];
}

export interface PackDocument {
  about: {
    company: string;
    period: string;
    from: string;
    to: string;
    comparedWithFrom: string;
    comparedWithTo: string;
    site: string;
    department: string;
    notes: string[];
  };
  headline: {
    name: string;
    value: number | null;
    unit: string;
    previous: number | null;
    changePercent: number | null;
    betterWhen: "higher" | "lower";
    meaning: string;
  }[];
  sections: {
    title: string;
    figures: {
      title: string;
      meaning: string;
      unit: string;
      points: { label: string; value: number }[];
    }[];
    tables: Table[];
  }[];
}

export interface PackDocumentOptions {
  /** Parts to leave out, by the keys of `packPartKeys`. */
  leaveOut: readonly string[];
  /** Real names. Off, each person is "Person 1", the same one throughout. */
  names: boolean;
  site: string | null;
  department: string | null;
}

/** People as numbers, each keeping theirs wherever they appear. */
function numbering() {
  const known = new Map<string, string>();
  return (name: string): string => {
    const key = name.trim().toLowerCase();
    if (!known.has(key)) known.set(key, `Person ${known.size + 1}`);
    return known.get(key)!;
  };
}

export function toDocument(pack: ManagementPack, options: PackDocumentOptions): PackDocument {
  const out = new Set(options.leaveOut);
  const numbered = numbering();
  const day = (iso: string) => iso.slice(0, 10);

  const section = (data: PackSectionData) => {
    const about = PACK_PEOPLE_SECTIONS.includes(data.section);
    const nameOf = (label: string) => (about && !options.names ? numbered(label) : label);
    const keys = packPartKeys(data);
    const tables: Table[] = [];
    if (data.trend && keys.trend && !out.has(keys.trend)) {
      tables.push({
        title: data.trendTitle ?? data.title,
        columns: ["Day", "Issues", "Work logged"],
        rows: data.trend.map((p) => [p.label, p.issues, p.work]),
      });
    }
    if (data.table && keys.table && !out.has(keys.table)) {
      const { title, columns, rows } = data.table;
      // The first column is the person. A staff number says who it is as surely.
      const secret = columns.indexOf("Employee no.");
      const hide = about && !options.names;
      tables.push({
        title,
        columns: columns.filter((_, i) => !hide || i !== secret),
        rows: rows.map((row) =>
          (hide ? [numbered(row[0] ?? ""), ...row.slice(1)] : row).filter(
            (_, i) => !hide || i !== secret,
          ),
        ),
      });
    }
    return {
      title: data.title,
      figures: data.series
        .filter((s) => !out.has(s.key))
        .map((s) => ({
          title: s.title,
          meaning: s.description,
          unit: s.unit,
          points: s.points.map((p) => ({ label: nameOf(p.label), value: p.value })),
        })),
      tables,
    };
  };

  const sections = pack.sections
    .map(section)
    .filter((s) => s.figures.length > 0 || s.tables.length > 0);
  if (pack.sites.length > 0 && !out.has("sites")) {
    sections.push({
      title: "Site by site",
      figures: [],
      tables: [
        {
          title: "The period at each site",
          columns: [
            "Site",
            "Issues",
            "Resolved",
            "Open",
            "Downtime (h)",
            "Tasks",
            "Routines",
            ...pack.serviceKinds.map((kind) => `Cartridges: ${kind}`),
          ],
          rows: pack.sites.map((s) => [
            s.site,
            s.issues,
            s.resolved,
            s.open,
            s.downtimeHours,
            s.tasks,
            s.routines,
            ...pack.serviceKinds.map((kind) => s.services[kind] ?? 0),
          ]),
        },
      ],
    });
  }

  return {
    about: {
      company: pack.companyName,
      period: pack.periodLabel,
      from: day(pack.window.from),
      to: day(pack.window.to),
      comparedWithFrom: day(pack.previousWindow.from),
      comparedWithTo: day(pack.previousWindow.to),
      site: options.site ?? "Every site",
      department: options.department ?? "Every department",
      notes: [
        "An empty value was not measured. It is not zero.",
        "Previous is the same figure for the period before.",
        "Change % is empty when there is no previous figure, or it was zero.",
        ...(options.names
          ? []
          : ["People are numbered instead of named. A person keeps the same number throughout."]),
      ],
    },
    headline: pack.indicators
      .filter((i) => !out.has(i.key))
      .map((i) => ({
        name: i.label,
        value: i.value,
        unit: i.unit,
        previous: i.previous,
        changePercent: i.changePct,
        betterWhen: i.higherIsBetter ? "higher" : "lower",
        meaning: i.hint,
      })),
    sections,
  };
}

const ABOUT: [keyof Omit<PackDocument["about"], "notes">, string][] = [
  ["company", "Company"],
  ["period", "Period"],
  ["from", "From"],
  ["to", "To"],
  ["comparedWithFrom", "Compared with, from"],
  ["comparedWithTo", "Compared with, to"],
  ["site", "Site"],
  ["department", "Department"],
];
const HEADLINE = ["Figure", "Value", "Unit", "Previous", "Change %", "Better when", "Meaning"];
const headlineRows = (doc: PackDocument): Cell[][] =>
  doc.headline.map((h) => [
    h.name,
    h.value,
    h.unit,
    h.previous,
    h.changePercent,
    h.betterWhen,
    h.meaning,
  ]);

/** One long table, as that is what a CSV can be: a row for every number and every cell. */
function toCsv(doc: PackDocument): string {
  // A negative number is a number. Only text can be a formula in disguise.
  const line = (cells: Cell[]) =>
    `${cells.map((c) => (typeof c === "number" ? String(c) : csvCell(c))).join(",")}\n`;
  const rows: Cell[][] = [
    [
      "Section",
      "Figure",
      "Item",
      "Value",
      "Unit",
      "Previous",
      "Change %",
      "Better when",
      "Meaning",
    ],
    ...ABOUT.map(([key, label]): Cell[] => ["About", label, null, doc.about[key]]),
    ...doc.about.notes.map((note): Cell[] => ["About", "Note", null, note]),
    ...headlineRows(doc).map(([name, ...rest]): Cell[] => [
      "Headline",
      name ?? null,
      null,
      ...rest,
    ]),
  ];
  for (const s of doc.sections) {
    for (const f of s.figures) {
      for (const p of f.points) {
        rows.push([s.title, f.title, p.label, p.value, f.unit, null, null, null, f.meaning]);
      }
    }
    for (const t of s.tables) {
      for (const row of t.rows) {
        t.columns.slice(1).forEach((column, i) => {
          rows.push([s.title, `${t.title}: ${column}`, String(row[0] ?? ""), row[i + 1] ?? null]);
        });
      }
    }
  }
  // Excel only reads a CSV as UTF-8 when it opens with this mark.
  return `\uFEFF${rows.map((row) => line([...row, ...Array<null>(9 - row.length).fill(null)])).join("")}`;
}

function toMarkdown(doc: PackDocument): string {
  const cell = (value: Cell) =>
    value === null
      ? ""
      : String(value)
          .replace(/\\/g, "\\\\")
          .replace(/\|/g, "\\|")
          .replace(/\s*\n\s*/g, " ");
  const table = (columns: string[], rows: Cell[][]) =>
    [columns, columns.map(() => "---"), ...rows]
      .map((row) => `| ${row.map((c) => cell(c)).join(" | ")} |`)
      .join("\n");
  const parts = [
    `# ${doc.about.company} — ${doc.about.period}`,
    ABOUT.map(([key, label]) => `- **${label}:** ${doc.about[key]}`).join("\n"),
    doc.about.notes.map((note) => `> ${note}`).join("\n>\n"),
  ];
  if (doc.headline.length > 0) {
    parts.push("## The month in numbers", table(HEADLINE, headlineRows(doc)));
  }
  for (const s of doc.sections) {
    parts.push(`## ${s.title}`);
    for (const f of s.figures) {
      parts.push(
        `### ${f.title}`,
        f.meaning,
        f.points.length > 0
          ? table(
              ["Item", f.unit],
              f.points.map((p) => [p.label, p.value]),
            )
          : "Nothing in this period.",
      );
    }
    for (const t of s.tables) parts.push(`### ${t.title}`, table(t.columns, t.rows));
  }
  return `${parts.join("\n\n")}\n`;
}

async function toXlsx(doc: PackDocument): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = "Reportly";
  const used = new Set<string>();
  const sheet = (name: string, columns: string[], rows: Cell[][]) => {
    // Excel allows 31 characters, and none of these.
    const base = name.replace(/[\\/?*[\]:]/g, " ").slice(0, 28);
    let title = base;
    for (let n = 2; used.has(title.toLowerCase()); n += 1) title = `${base} ${n}`;
    used.add(title.toLowerCase());
    const page = book.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1 }] });
    page.addRow(columns).font = { bold: true };
    for (const row of rows) page.addRow(row);
    columns.forEach((label, i) => {
      const longest = Math.max(label.length, ...rows.map((r) => String(r[i] ?? "").length));
      page.getColumn(i + 1).width = Math.min(60, longest + 3);
    });
  };
  sheet(
    "About",
    ["", ""],
    [
      ...ABOUT.map(([key, label]): Cell[] => [label, doc.about[key]]),
      ...doc.about.notes.map((note): Cell[] => ["Note", note]),
    ],
  );
  if (doc.headline.length > 0) sheet("Headline", HEADLINE, headlineRows(doc));
  for (const s of doc.sections) {
    const points = s.figures.flatMap((f) =>
      f.points.map((p): Cell[] => [f.title, p.label, p.value, f.unit, f.meaning]),
    );
    if (points.length > 0) sheet(s.title, ["Figure", "Item", "Value", "Unit", "Meaning"], points);
    for (const t of s.tables) sheet(t.title, t.columns, t.rows);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** The document as a file: what to send, and what to call it. */
export async function writeDocument(
  doc: PackDocument,
  format: PackExportFormat,
): Promise<{ body: string | Buffer; type: string }> {
  switch (format) {
    case "json":
      return { body: `${JSON.stringify(doc, null, 2)}\n`, type: "application/json; charset=utf-8" };
    case "csv":
      return { body: toCsv(doc), type: "text/csv; charset=utf-8" };
    case "md":
      return { body: toMarkdown(doc), type: "text/markdown; charset=utf-8" };
    case "xlsx":
      return {
        body: await toXlsx(doc),
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      };
  }
}
