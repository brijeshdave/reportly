// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links from a spreadsheet. Pure: bytes in, rows and per-row problems out.
//
// The headers are the ones the register was already kept under, so an existing sheet
// goes in as it is. A blank cell leaves what is stored alone.
import { ISP_DETAIL_FIELDS, type IspDetailKey } from "@reportly/shared";

import {
  type RowProblem,
  buildWorkbook,
  gridFromCsv,
  gridFromXlsx,
  headerMapping,
  rowReader,
} from "@/core/spreadsheet/index.js";

const MAIN = {
  name: "Title",
  company: "Company",
  location: "Location",
  status: "ISP Status",
  provider: "ISP Provider",
  linkType: "Link Type",
  priority: "Priority",
  bandwidthMbps: "Bandwidth (Mbps)",
  connectionCode: "Connection Code",
  serviceId: "Service ID",
  circuitId: "Circuit ID",
  accountId: "Account ID",
  planExpiry: "Plan Expiry",
  slaPercent: "SLA %",
  monthlyCost: "Monthly Cost",
  monitorId: "MonitorID",
  pppoeUser: "PPPoE User",
  pppoePassword: "PPPoE Password",
  notes: "Notes",
} as const;
type MainColumn = keyof typeof MAIN;
type Column = MainColumn | IspDetailKey;

const HEADERS = {
  ...MAIN,
  ...Object.fromEntries(ISP_DETAIL_FIELDS.map((f) => [f.key, f.header])),
} as Record<Column, string>;
const COLUMNS = Object.keys(HEADERS) as Column[];

export interface ParsedLinkRow {
  line: number;
  /** Only the cells that say something. */
  cells: Partial<Record<MainColumn, string>>;
  details: Partial<Record<IspDetailKey, string>>;
}
export interface LinkParseResult {
  rows: ParsedLinkRow[];
  problems: RowProblem[];
}

function fromGrid(grid: (string | null)[][]): LinkParseResult {
  const header = grid[0];
  if (!header) return { rows: [], problems: [{ line: 0, message: "The file is empty" }] };
  const mapping = headerMapping(header, COLUMNS, HEADERS);
  if (!mapping.includes("name")) {
    return {
      rows: [],
      problems: [
        {
          line: 1,
          message: 'No "Title" column found. Download the template and keep its header row.',
        },
      ],
    };
  }
  const rows: ParsedLinkRow[] = [];
  const problems: RowProblem[] = [];
  const seen = new Map<string, number>();
  for (let r = 1; r < grid.length; r += 1) {
    const cells = grid[r] ?? [];
    if (cells.every((c) => c === null)) continue;
    const line = r + 1;
    const value = rowReader(cells, mapping);
    const pick = <K extends Column>(keys: readonly K[]) =>
      Object.fromEntries(
        keys.flatMap((key) => {
          const text = value(key);
          return text === null ? [] : [[key, text]];
        }),
      ) as Partial<Record<K, string>>;
    const main = pick(Object.keys(MAIN) as MainColumn[]);
    if (!main.name) {
      problems.push({ line, message: "Title is required" });
      continue;
    }
    const key = `${main.company ?? ""}/${main.name}`.toLowerCase();
    const first = seen.get(key);
    if (first !== undefined) {
      problems.push({ line, message: `"${main.name}" is already on line ${first}` });
      continue;
    }
    seen.set(key, line);
    rows.push({ line, cells: main, details: pick(ISP_DETAIL_FIELDS.map((f) => f.key)) });
  }
  return { rows, problems };
}

export const parseCsv = (text: string): LinkParseResult => fromGrid(gridFromCsv(text));
export const parseXlsx = async (buffer: Buffer): Promise<LinkParseResult> =>
  fromGrid(await gridFromXlsx(buffer, COLUMNS.length));

/** A date as people type one: 2026-12-31, or day first. Null if it is neither. */
export function readDay(text: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  const dayFirst = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  const parts = iso
    ? [iso[1], iso[2], iso[3]]
    : dayFirst
      ? [dayFirst[3], dayFirst[2], dayFirst[1]]
      : null;
  // Excel hands a real date cell over as JavaScript prints one.
  if (!parts) {
    const at = /^[A-Z][a-z]{2} /.test(text) ? new Date(text) : null;
    return at && !Number.isNaN(at.getTime()) ? at.toISOString().slice(0, 10) : null;
  }
  const day = `${parts[0]}-${parts[1]!.padStart(2, "0")}-${parts[2]!.padStart(2, "0")}`;
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
}

const EXAMPLE: Partial<Record<Column, string>> = {
  name: "Head office fibre",
  location: "Head office",
  status: "Active",
  provider: "Example Telecom",
  linkType: "Lease Line",
  priority: "Primary",
  bandwidthMbps: "100",
  slaPercent: "99.5",
};

export const buildTemplate = (): Promise<Buffer> =>
  buildWorkbook(
    "Internet links",
    COLUMNS.map((c) => HEADERS[c]),
    [COLUMNS.map((c) => EXAMPLE[c] ?? "")],
  );
