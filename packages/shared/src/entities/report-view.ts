// Author: Brijesh Dave <https://github.com/brijeshdave>
// Generated reports — a shaped, grouped, printable/exportable view over the
// journal. A **report view** is a saved definition (a date range, a grouping, the
// columns, and the filters); running one against the journal yields a **report
// result** (rows gathered into groups, with subtotals). Nothing here is stored as
// an aggregate — a result is computed on every read from the journal, so it is
// always current and always scoped to what the caller may already see.
//
// System views are the ones we ship: they cannot be edited or deleted, only run or
// cloned. A clone becomes an ordinary custom view its owner may customise and share
// — with nobody (private), the whole company, or specific groups. The rows a view
// returns are governed by the journal's own reporting-line and location scope, not
// by who may see the view: sharing widens which *shapes* people may run, never
// which rows they may read.
import { z } from "zod";

import type { Permission } from "@/auth/permissions.js";

import { nameSchema, timestampsSchema, uuidSchema } from "@/entities/common.js";
import { ISP_DETAIL_FIELDS } from "@/entities/isp.js";
import { reportKindSchema } from "@/entities/report.js";
import type { FeatureId } from "@/settings/features.js";

// --- the pieces a definition is built from ---

/**
 * The date window a report covers. The named presets resolve to concrete `from`/`to`
 * on the server against the caller's day; `custom` uses the definition's own dates.
 * A report reads `reportDate` (when it was filed), so "this week" means filed this
 * week — the same field the journal list sorts by.
 */
export const REPORT_RANGES = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_year",
  "this_fy",
  "last_fy",
  "custom",
] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];
export const reportRangeSchema = z.enum(REPORT_RANGES);

/** Human labels for the range picker; the server never reads these. */
export const REPORT_RANGE_LABELS: Record<ReportRange, string> = {
  today: "Today",
  yesterday: "Yesterday",
  this_week: "This week",
  last_week: "Last week",
  this_month: "This month",
  last_month: "Last month",
  this_year: "This calendar year",
  this_fy: "This financial year (Apr–Mar)",
  last_fy: "Last financial year",
  custom: "Custom range",
};

/**
 * How rows are gathered into sections, each with its own subtotal. `none` is a flat
 * table. Every other value is a dimension the journal already carries, so a group
 * can never leak a row the flat report would not have shown.
 */
export const REPORT_GROUPINGS = [
  "none",
  "date",
  "location",
  "department",
  "category",
  "author",
  "assignee",
  "severity",
  "status",
  "asset",
  "kind",
  "designation",
] as const;
export type ReportGrouping = (typeof REPORT_GROUPINGS)[number];
export const reportGroupingSchema = z.enum(REPORT_GROUPINGS);

export const REPORT_GROUPING_LABELS: Record<ReportGrouping, string> = {
  none: "No grouping (flat list)",
  date: "By day",
  location: "By location",
  department: "By department",
  category: "By category",
  author: "By person (author)",
  assignee: "By assignee",
  severity: "By severity",
  status: "By status",
  asset: "By asset",
  kind: "By kind (issue / work)",
  designation: "By designation",
};

/**
 * The columns a report table may show. A superset — a definition picks a subset and
 * an order. These are the fields the journal row already carries (plus the derived
 * duration and the linked asset labels), so no column implies a wider read.
 */
export const REPORT_COLUMNS = [
  "date",
  "kind",
  "title",
  "issueSummary",
  "workSummary",
  "category",
  "department",
  "location",
  "asset",
  "author",
  "assignee",
  "severity",
  "status",
  "duration",
  "age",
  "points",
] as const;
export type ReportColumn = (typeof REPORT_COLUMNS)[number];
export const reportColumnSchema = z.enum(REPORT_COLUMNS);

export const REPORT_COLUMN_LABELS: Record<ReportColumn, string> = {
  date: "Date",
  kind: "Kind",
  title: "Issue / title",
  issueSummary: "Description",
  workSummary: "Work done",
  category: "Category",
  department: "Department",
  location: "Location",
  asset: "Asset",
  author: "Reported by",
  assignee: "Assigned to",
  severity: "Severity",
  status: "Status",
  duration: "Time spent",
  age: "Age (days)",
  points: "Points",
};

/** A sensible default column set for a fresh custom report. */
export const DEFAULT_REPORT_COLUMNS: ReportColumn[] = [
  "date",
  "title",
  "issueSummary",
  "category",
  "location",
  "asset",
  "workSummary",
  "duration",
];

/**
 * What a report reads. The journal (issues & work) is the default; downtime and
 * reliability are separate sources — outages and the MTBF/MTTR figures rolled up
 * from them. Each has its own columns, so a row is pre-formatted server-side into
 * `cells` and the table/exports stay source-agnostic.
 */
export const REPORT_SOURCES = [
  "journal",
  "downtime",
  "reliability",
  "leaderboard",
  "shift_roster",
  "shift_changes",
  "shift_coverage",
  "shift_attendance",
  "routine_log",
  "routine_compliance",
  "part_register",
  "part_services",
  "part_consumption",
  "part_health",
  "printer_health",
  "part_failures",
  "part_workload",
  // Who put cartridges in, who took them out, and who did anything to them
  // afterwards. Asked for from use: "how many cartridges where removed, installed
  // and refilled and serviced by whom... is that possible to analyse if any user
  // just remove and install cartridge and left it without service".
  "part_handling",
  // What each machine and each cartridge has actually printed. Both are read off
  // the printer's counter — a cartridge carries no count of its own — so they are
  // the same arithmetic asked from two ends, and they agree by construction.
  "printer_pages",
  "part_pages",
  // Who in a department did how much, over a window. Three views of one query —
  // the same counts per person, per person per day, and the people doing little
  // or nothing — which is why they share a filter set and a sort.
  "dept_workload",
  "dept_workload_daily",
  // The same people and the same window, cut by what the work *was*: a column per
  // severity and a column per category. Asked for as "a same report severity wise
  // for all users, one with category wise for all users" — the flat totals say how
  // much somebody did and nothing about what kind of thing it was.
  "dept_workload_severity",
  "dept_workload_category",
  "dept_irregularity",
  // "Has done nothing at all since when", which is a different question from
  // "did less than N in a window" — somebody who filed forty entries on the 1st and
  // nothing since is invisible to the irregularity report and the point of this one.
  "dept_silence",
  // Who the work was *about*. `end_user_issues` is a row per entry naming somebody,
  // `end_user_summary` a row per person — which is the question management actually
  // asks: whose equipment keeps failing, and who keeps needing help.
  "end_user_issues",
  "end_user_summary",
  // The daily printer log: the sheet itself, then the same pages by machine, by
  // place and by month, and the days nobody read one.
  "print_log_daily",
  "print_log_printers",
  "print_log_places",
  "print_log_monthly",
  "print_log_missed",
  // Every entry wherever it was typed, then the pages by day and week, and who types them.
  "print_log_entries",
  "print_log_days",
  "print_log_weekly",
  "print_log_people",
  // The daily storage log: the readings, where each volume stands, and where it is going.
  "storage_log_daily",
  "storage_log_usage",
  "storage_log_growth",
  "storage_log_forecast",
  "storage_log_missed",
  // Internet links: uptime from the finished days, outages from the outage log.
  "isp_uptime",
  "isp_daily",
  "isp_outages",
  "isp_sr",
  "isp_sr_history",
  "isp_providers",
  "isp_sla",
  "isp_sites",
  // Memos the reader may read anyway: each one, then counted by person.
  "memo_register",
  "memo_people",
] as const;
export type ReportSource = (typeof REPORT_SOURCES)[number];

/**
 * The permission that opens each report.
 *
 * Exhaustive by type: adding a source without a key stops the build here, which is
 * the point — the next report will be written by somebody who has not read this
 * file, and an unguarded report is one that quietly shows itself to everybody.
 */
export const REPORT_VIEW_PERMISSION: Record<ReportSource, Permission> = {
  journal: "reports:view:journal",
  downtime: "reports:view:downtime",
  reliability: "reports:view:reliability",
  leaderboard: "reports:view:leaderboard",
  shift_roster: "reports:view:shift_roster",
  shift_changes: "reports:view:shift_changes",
  shift_coverage: "reports:view:shift_coverage",
  shift_attendance: "reports:view:shift_attendance",
  routine_log: "reports:view:routine_log",
  routine_compliance: "reports:view:routine_compliance",
  part_register: "reports:view:part_register",
  part_services: "reports:view:part_services",
  part_consumption: "reports:view:part_consumption",
  part_health: "reports:view:part_health",
  printer_health: "reports:view:printer_health",
  part_failures: "reports:view:part_failures",
  part_workload: "reports:view:part_workload",
  part_handling: "reports:view:part_handling",
  printer_pages: "reports:view:printer_pages",
  part_pages: "reports:view:part_pages",
  dept_workload: "reports:view:dept_workload",
  dept_workload_daily: "reports:view:dept_workload_daily",
  dept_workload_severity: "reports:view:dept_workload_severity",
  dept_workload_category: "reports:view:dept_workload_category",
  dept_silence: "reports:view:dept_silence",
  dept_irregularity: "reports:view:dept_irregularity",
  end_user_issues: "reports:view:end_user_issues",
  end_user_summary: "reports:view:end_user_summary",
  print_log_daily: "reports:view:print_log_daily",
  print_log_printers: "reports:view:print_log_printers",
  print_log_places: "reports:view:print_log_places",
  print_log_monthly: "reports:view:print_log_monthly",
  print_log_missed: "reports:view:print_log_missed",
  print_log_entries: "reports:view:print_log_entries",
  print_log_days: "reports:view:print_log_days",
  print_log_weekly: "reports:view:print_log_weekly",
  print_log_people: "reports:view:print_log_people",
  storage_log_daily: "reports:view:storage_log_daily",
  storage_log_usage: "reports:view:storage_log_usage",
  storage_log_growth: "reports:view:storage_log_growth",
  storage_log_forecast: "reports:view:storage_log_forecast",
  storage_log_missed: "reports:view:storage_log_missed",
  isp_uptime: "reports:view:isp_uptime",
  isp_daily: "reports:view:isp_daily",
  isp_outages: "reports:view:isp_outages",
  isp_sr: "reports:view:isp_sr",
  isp_sr_history: "reports:view:isp_sr_history",
  isp_providers: "reports:view:isp_providers",
  isp_sla: "reports:view:isp_sla",
  isp_sites: "reports:view:isp_sites",
  memo_register: "reports:view:memo_register",
  memo_people: "reports:view:memo_people",
};

/**
 * How each report's rows must be narrowed to what the reader is allowed to see.
 *
 * Two shapes, and the difference is whether there is a person in the row:
 *
 * - `people` — the row is somebody's work, so it narrows by **the reader plus their
 *   downline**, by company, and by site. This is the rule the journal already
 *   enforces; the reporting line decides who may read whose work.
 * - `place` — the row is a machine, a cartridge or a shift slot: no person to narrow
 *   by, so company and site decide it. The reporting line does not apply to a pump.
 *
 * Exhaustive by type, like `REPORT_VIEW_PERMISSION` above, and for the same reason:
 * adding a source without saying how it narrows stops the build. A report that
 * forgets to narrow does not look broken — it looks like a report with more rows,
 * which is exactly why nobody notices until the wrong plant's figures are in a
 * meeting.
 */
export type ReportScopeShape = "people" | "place";

export const REPORT_SCOPE: Record<ReportSource, ReportScopeShape> = {
  journal: "people",
  downtime: "people",
  reliability: "place",
  leaderboard: "people",
  // The rota is a place's timetable: who is on at this site this week. Who may see
  // it is the site, not the reporting line — a shift lead reads the whole board.
  shift_roster: "place",
  shift_changes: "place",
  shift_coverage: "place",
  // Days worked per person — but the rota it counts is a site's board, and it is
  // already gated on being able to read the department. Narrowing it to the
  // reader's downline as well would leave a shift lead reading a board they run
  // with half its rows missing.
  shift_attendance: "place",
  routine_log: "people",
  routine_compliance: "people",
  part_register: "place",
  part_services: "place",
  part_consumption: "place",
  part_health: "place",
  printer_health: "place",
  part_failures: "place",
  part_workload: "place",
  part_handling: "place",
  printer_pages: "place",
  part_pages: "place",
  // Every row is somebody's work, so the reporting line decides who may read it:
  // the reader plus their downline, narrowed by company and site. A head of
  // department sees their nested organisation and nobody else's.
  dept_workload: "people",
  dept_workload_daily: "people",
  dept_workload_severity: "people",
  dept_workload_category: "people",
  dept_silence: "people",
  dept_irregularity: "people",
  // Every row is still made of somebody's entries, so the reporting line decides
  // what may be read. An end user is not a person in the hierarchy, but the entry
  // naming them was filed by somebody who is — narrowing by the reader's downline
  // is what stops one plant's helpdesk reading another's.
  end_user_issues: "people",
  end_user_summary: "people",
  print_log_daily: "place",
  print_log_printers: "place",
  print_log_places: "place",
  print_log_monthly: "place",
  print_log_missed: "place",
  print_log_entries: "place",
  print_log_days: "place",
  print_log_weekly: "place",
  print_log_people: "place",
  storage_log_daily: "place",
  storage_log_usage: "place",
  storage_log_growth: "place",
  storage_log_forecast: "place",
  storage_log_missed: "place",
  isp_uptime: "place",
  isp_daily: "place",
  isp_outages: "place",
  isp_sr: "place",
  isp_sr_history: "place",
  isp_providers: "place",
  isp_sla: "place",
  isp_sites: "place",
  memo_register: "people",
  memo_people: "people",
};

/** Every per-report key, for seeding a role that may read all of them. */
export const ALL_REPORT_VIEW_PERMISSIONS: readonly Permission[] = REPORT_SOURCES.map(
  (source) => REPORT_VIEW_PERMISSION[source],
);
export const reportSourceSchema = z.enum(REPORT_SOURCES);

export const REPORT_SOURCE_LABELS: Record<ReportSource, string> = {
  journal: "Journal — issues & work",
  downtime: "Downtime — outages",
  reliability: "Reliability — MTBF / MTTR",
  leaderboard: "Leaderboard — points earned",
  shift_roster: "Shift roster — who works when",
  shift_changes: "Shift changes — schedule change history",
  shift_coverage: "Shift coverage — assigned & gaps",
  shift_attendance: "Shift attendance — days per person",
  routine_log: "Routine log — completions",
  routine_compliance: "Routine compliance — done vs missed",
  part_register: "Cartridges — the register",
  part_services: "Cartridge services — refills & repairs",
  part_consumption: "Consumable usage — what was used up",
  part_health: "Cartridge health — failures & yield",
  printer_health: "Printer health — which machines eat cartridges",
  part_failures: "Cartridge failures — what failed, after whose work",
  part_workload: "Cartridge workload — who serviced how many, and what came back",
  part_handling: "Cartridge handling — who fits, who removes, and who services",
  printer_pages: "Printer pages — what each machine has printed",
  part_pages: "Cartridge pages — what each cartridge has printed",
  dept_workload: "Department workload — what each person did",
  dept_workload_daily: "Department workload by day — each person, day by day",
  dept_workload_severity: "Workload by severity — each person, how bad the issues were",
  dept_workload_category: "Workload by category — each person, what kind of work",
  dept_silence: "Gone quiet — who has logged nothing, and for how long",
  dept_irregularity: "Irregularity — who did little or nothing",
  end_user_issues: "End users — every issue, by person affected",
  end_user_summary: "End users — summary per person",
  print_log_daily: "Print log — daily readings",
  print_log_printers: "Print log — pages by printer",
  print_log_places: "Print log — pages by site and department",
  print_log_monthly: "Print log — month by month",
  print_log_missed: "Print log — missed readings",
  print_log_entries: "Print log — every entry, who and when",
  print_log_days: "Print log — totals by day",
  print_log_weekly: "Print log — week by week",
  print_log_people: "Print log — entries by person",
  storage_log_daily: "Storage log — every reading",
  storage_log_usage: "Storage log — how full each volume is",
  storage_log_growth: "Storage log — growth by volume",
  storage_log_forecast: "Storage log — days until full",
  storage_log_missed: "Storage log — missed readings",
  isp_uptime: "Internet links — uptime by link",
  isp_daily: "Internet links — day by day",
  isp_outages: "Internet links — outage log",
  isp_sr: "Internet links — service requests",
  isp_sr_history: "Internet links — service request history",
  isp_providers: "Internet links — provider comparison",
  isp_sla: "Internet links — SLA by month",
  isp_sites: "Internet links — site availability",
  memo_register: "Memos — the register",
  memo_people: "Memos — summary by person",
};

/** The sources that read the cartridges module, hidden where it is switched off. */
export const PART_SOURCES = [
  "part_register",
  "part_services",
  "part_consumption",
  "part_health",
  "printer_health",
  "part_failures",
  "part_workload",
  "part_handling",
  "printer_pages",
  "part_pages",
] as const;
/** The daily printer log's reports, offered only where the company keeps one. */
export function isPrintLogSource(source: ReportSource): boolean {
  return source.startsWith("print_log_");
}
/** The daily storage log's reports, offered only where the company keeps one. */
export function isStorageLogSource(source: ReportSource): boolean {
  return source.startsWith("storage_log_");
}
/** The internet link reports, offered only where the company watches its links. */
export function isIspSource(source: ReportSource): boolean {
  return source.startsWith("isp_");
}
/** The memo reports, offered only where the company writes memos. */
export function isMemoSource(source: ReportSource): boolean {
  return source.startsWith("memo_");
}
export function isPartSource(source: ReportSource): boolean {
  return (PART_SOURCES as readonly string[]).includes(source);
}

/** The optional feature a report belongs to. Off, the report is not offered. */
export function reportFeature(source: ReportSource): FeatureId | null {
  if (isPartSource(source)) return "parts";
  if (isPrintLogSource(source)) return "printLog";
  if (isStorageLogSource(source)) return "storageLog";
  if (isIspSource(source)) return "ispMonitoring";
  if (isMemoSource(source)) return "memos";
  return null;
}

/**
 * Whether narrowing by person means anything for this source.
 *
 * The register is a statement about cartridges and the two health reports
 * aggregate tours of duty; neither has a person to narrow by. Offering the
 * picker there and quietly ignoring it would be worse than not offering it —
 * a filter that changes nothing reads as a broken filter.
 */
export function sourceSupportsPerson(source: ReportSource): boolean {
  return (
    source === "part_services" ||
    source === "part_consumption" ||
    source === "part_failures" ||
    source === "part_workload"
  );
}

/** The sources that read the schedule (scoped to one department, not the journal). */
export const SHIFT_SOURCES = [
  "shift_roster",
  "shift_changes",
  "shift_coverage",
  "shift_attendance",
] as const;
export function isShiftSource(source: ReportSource): boolean {
  return (SHIFT_SOURCES as readonly string[]).includes(source);
}

/** Columns for each schedule report (one row per… assignment / change / date-shift / person). */
export const SHIFT_ROSTER_COLUMNS = ["date", "person", "shift", "hours"] as const;
export const SHIFT_CHANGE_COLUMNS = ["date", "person", "change", "action", "actor"] as const;
export const SHIFT_COVERAGE_COLUMNS = ["date", "shift", "assigned", "status"] as const;
export const SHIFT_ATTENDANCE_COLUMNS = [
  "person",
  "working",
  "off",
  "leave",
  "holiday",
  "doubles",
] as const;

/**
 * Columns for the department workload summary.
 *
 * One row per person. The by-day report has no fixed column set at all — its
 * columns are the days of whatever period was asked for, so it builds them, and its
 * headers, as it runs.
 * `workingDays` reads "18 / 24" — days rostered working over the highest anybody
 * in the same grouping was rostered — because a count of work means nothing
 * without the days that were available to do it in.
 *
 * `points` sits outside `total` deliberately: counts and points are different
 * units, and adding them would produce a number that means nothing.
 */
export const DEPT_WORKLOAD_COLUMNS = [
  "person",
  "workingDays",
  "issues",
  "plannedWork",
  "tasks",
  // Split from a single "cartridges" number. Fitting a part, taking one out and
  // servicing one were added together, so "cartridge refilled" and "cartridge
  // serviced" could not be told apart — which is what the report was being read for.
  "partsFitted",
  "partsRemoved",
  "partsServiced",
  "routines",
  // What was due and did not happen. A report of what somebody got through says
  // nothing about what they did not, and the two together are the actual picture:
  // six jobs finished reads very differently beside two missed and beside twenty.
  "tasksOverdue",
  "routinesMissed",
  "points",
  "total",
] as const;

/**
 * Columns for the irregularity report — the raw total, the rate and the bar it is
 * being judged against, all on the row. Asked for that way ("both, side by side"):
 * a threshold with no context is a number somebody has to take on trust.
 */
/**
 * Columns for the silence report: when each kind of thing last happened, and how
 * long ago. The date and the gap both on the row, because "18 days" is what sorts
 * and "12 Sep" is what a person recognises.
 */
export const DEPT_SILENCE_COLUMNS = [
  "person",
  "lastJournal",
  "lastTask",
  "lastRoutine",
  "lastPart",
  "quietest",
  "silentDays",
] as const;

export const DEPT_IRREGULARITY_COLUMNS = [
  "person",
  "workingDays",
  "total",
  "perDay",
  "groupAverage",
  "below",
] as const;

/** Columns for the routine reports (one row per completion / per person). */
export const ROUTINE_LOG_COLUMNS = [
  "date",
  "routine",
  "person",
  "status",
  "started",
  "finished",
] as const;
export const ROUTINE_COMPLIANCE_COLUMNS = [
  "person",
  "due",
  "completed",
  "missed",
  "onTime",
] as const;

/**
 * Columns for the two end-user reports.
 *
 * The detail report keeps `endUser` first: it is what the report is sorted and read
 * by, and putting the date first would make it look like the journal with an extra
 * column. The summary counts what a helpdesk is judged on — how often somebody
 * needed help, how much of it was serious, and how long they waited.
 */
export const END_USER_ISSUE_COLUMNS = [
  "endUser",
  "employeeNumber",
  "date",
  "title",
  "kind",
  "category",
  "severity",
  "status",
  "assignee",
  "duration",
] as const;

export const END_USER_SUMMARY_COLUMNS = [
  "endUser",
  "employeeNumber",
  "department",
  "entries",
  "issues",
  "open",
  "worst",
  "repeatCategory",
  "mttr",
  "lastEntry",
] as const;

/**
 * The product area a report belongs to, derived from its source. Used as the report's
 * tag/chip and to group the Reports library into tabs — one consistent domain per
 * source rather than free-form tags.
 */
export const REPORT_DOMAINS = [
  "Journal",
  "End users",
  "Downtime",
  "Reliability",
  "Leaderboard",
  "Scheduling",
  "Routines",
  "Cartridges",
  "Print log",
  "Storage log",
  "Internet links",
  "Memos",
  "Workload",
] as const;
export type ReportDomain = (typeof REPORT_DOMAINS)[number];

export function reportDomain(source: ReportSource): ReportDomain {
  if (source.startsWith("end_user_")) return "End users";
  if (source.startsWith("dept_")) return "Workload";
  if (source.startsWith("shift_")) return "Scheduling";
  if (source.startsWith("routine_")) return "Routines";
  if (isPartSource(source)) return "Cartridges";
  if (isPrintLogSource(source)) return "Print log";
  if (isStorageLogSource(source)) return "Storage log";
  if (isIspSource(source)) return "Internet links";
  if (isMemoSource(source)) return "Memos";
  switch (source) {
    case "downtime":
      return "Downtime";
    case "reliability":
      return "Reliability";
    case "leaderboard":
      return "Leaderboard";
    default:
      return "Journal";
  }
}

/** Columns for a performance leaderboard (one row per person, ranked by points). */
export const LEADERBOARD_COLUMNS = ["rank", "person", "points", "own", "team"] as const;

// --- the dedicated leaderboard page (podium view, not the tabular report) ---

/** How many places the board shows. Five by default. */
export const LEADERBOARD_LIMITS = [3, 5, 10] as const;
export type LeaderboardLimit = (typeof LEADERBOARD_LIMITS)[number];
export const DEFAULT_LEADERBOARD_LIMIT: LeaderboardLimit = 5;

// The leaderboard is always read a financial year at a time (April–March), either
// the whole year or one month within it. A financial year is named by the calendar
// year it starts in: FY 2026-27 → fyStart 2026.

/** The calendar year the current financial year began (April). FY 2026-27 → 2026. */
export function currentFinancialYearStart(now: Date = new Date()): number {
  // Months are 0-based; March is 2, April is 3.
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

/** "FY 2026-27" for fyStart 2026. */
export function financialYearLabel(fyStart: number): string {
  return `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, "0")}`;
}

/**
 * The earliest financial year the leaderboard offers — the app's first year of data,
 * with one before it kept for testing. The list runs from here up to the current
 * financial year, so a new year appears on its own each April with no code change.
 */
export const EARLIEST_LEADERBOARD_FY = 2025;

/** The financial years to choose from, newest first: current FY down to the earliest. */
export function financialYearOptions(now: Date = new Date()): number[] {
  const current = currentFinancialYearStart(now);
  const earliest = Math.min(EARLIEST_LEADERBOARD_FY, current);
  return Array.from({ length: current - earliest + 1 }, (_, i) => current - i);
}

const MONTH_NAMES = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

/** The short label for a 1-based calendar month, e.g. 4 → "APR". */
export function monthLabel(month: number): string {
  return MONTH_NAMES[month - 1] ?? "";
}

/**
 * The twelve months of a financial year in order — April … March — each with its
 * 1-based calendar month and a generic label (APR, MAY …). The year is not in the
 * label: it is fixed by the financial year already chosen alongside it.
 */
export const FINANCIAL_YEAR_MONTHS: { month: number; label: string }[] = Array.from(
  { length: 12 },
  (_, i) => {
    const month = ((3 + i) % 12) + 1; // April(4) … December(12), January(1) … March(3)
    return { month, label: monthLabel(month) };
  },
);

export const leaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  userId: z.string(),
  name: nameSchema,
  /** Null when they have no picture — the page shows initials. */
  avatarVersion: z.number().nullable(),
  points: z.number(),
  own: z.number(),
  team: z.number(),
});
export type LeaderboardEntry = z.infer<typeof leaderboardEntrySchema>;

export const leaderboardResultSchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  /** The financial year the standings cover, named by its starting calendar year. */
  fyStart: z.number().int(),
  /** The 1-based calendar month within that year, or null for the whole year. */
  month: z.number().int().min(1).max(12).nullable(),
  departmentId: uuidSchema.nullable(),
  departmentName: z.string().nullable(),
  limit: z.number().int().positive(),
  /** Everyone with points in the window (before the top-N cut) — for "of N people". */
  totalPeople: z.number().int().nonnegative(),
  entries: z.array(leaderboardEntrySchema),
});
export type LeaderboardResult = z.infer<typeof leaderboardResultSchema>;

/** The query the leaderboard page sends. */
export const leaderboardQuerySchema = z.object({
  departmentId: uuidSchema.optional(),
  /** The financial year to rank, by its starting calendar year. Defaults to the current one. */
  fyStart: z.coerce
    .number()
    .int()
    .min(2000)
    .max(2100)
    .default(() => currentFinancialYearStart()),
  /** A single calendar month (1–12) within that year; omit for the whole year. */
  month: z.coerce.number().int().min(1).max(12).optional(),
  limit: z.coerce
    .number()
    .int()
    .refine((n): n is LeaderboardLimit => (LEADERBOARD_LIMITS as readonly number[]).includes(n))
    .default(DEFAULT_LEADERBOARD_LIMIT),
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).optional(),
});
export type LeaderboardQuery = z.infer<typeof leaderboardQuerySchema>;

/** Columns for a downtime report (one row per outage). */
export const DOWNTIME_COLUMNS = [
  "date",
  "asset",
  "reason",
  "start",
  "end",
  "downtime",
  "reporter",
] as const;
/** Columns for a reliability report (one row per asset subtree). */
export const RELIABILITY_COLUMNS = [
  "asset",
  "failures",
  "open",
  "downtime",
  "mttr",
  "mtbf",
  "availability",
] as const;
/** Columns for a per-month reliability report (one row per month of one asset). */
export const RELIABILITY_MONTHLY_COLUMNS = [
  "month",
  "failures",
  "open",
  "downtime",
  "mttr",
  "mtbf",
  "availability",
] as const;
/** Columns for a per-device reliability report (one row per device). */
export const RELIABILITY_DEVICE_COLUMNS = [
  "device",
  "failures",
  "open",
  "downtime",
  "mttr",
  "mtbf",
  "availability",
] as const;

/** Labels for every column across all sources — the renderer/export reads these. */
export const ALL_REPORT_COLUMN_LABELS: Record<string, string> = {
  ...REPORT_COLUMN_LABELS,
  // cartridges
  cartridge: "Cartridge",
  model: "Model",
  partStatus: "Status",
  where: "Where",
  cycles: "Cycles",
  meanPages: "Mean pages",
  ratedPages: "Rated pages",
  serviceKind: "What was done",
  used: "Used",
  consumable: "Consumable",
  unit: "Unit",
  quantity: "Quantity",
  jobs: "Jobs",
  tours: "Tours",
  // `failures` is already labelled by the reliability block below, and means the
  // same thing here.
  verdict: "Verdict",
  printer: "Printer",
  printerType: "Type",
  lastedDays: "Lasted",
  pages: "Pages",
  servicedBy: "Serviced by",
  services: "Services",
  breakdown: "Of which",
  cartridges: "Cartridges",
  partsFitted: "Fitted",
  partsRemoved: "Removed",
  partsServiced: "Serviced",
  installed: "Fitted",
  removed: "Removed",
  removedFaulty: "Removed faulty",
  serviced: "Serviced",
  leftUnserviced: "Left unserviced",
  swapRatio: "Services per removal",
  tasksOverdue: "Tasks not done",
  routinesMissed: "Routines missed",
  lastJournal: "Last entry",
  lastTask: "Last task",
  lastRoutine: "Last routine",
  lastPart: "Last cartridge",
  quietest: "Last of anything",
  silentDays: "Days quiet",
  cameBack: "Came back faulty",
  removedBy: "Taken out by",
  reversed: "Points",
  // downtime
  start: "Down from",
  end: "Back up",
  downtime: "Downtime",
  reason: "Reason",
  reporter: "Logged by",
  // reliability
  failures: "Failures",
  open: "Still open",
  mttr: "MTTR",
  mtbf: "MTBF",
  availability: "Availability",
  month: "Month",
  device: "Device",
  // leaderboard
  rank: "#",
  person: "Person",
  own: "Own",
  team: "From team",
  // shift changes
  change: "Change",
  action: "Action",
  actor: "By",
  // department workload
  workingDays: "Working days",
  issues: "Issues",
  plannedWork: "Planned work",
  tasks: "Tasks",
  routines: "Routines",
  total: "Total",
  perDay: "Per working day",
  groupAverage: "Group average",
  below: "Below",
  // shift roster / coverage / attendance
  shift: "Shift",
  hours: "Hours",
  assigned: "Assigned",
  working: "Working",
  off: "Off (W/O)",
  leave: "Leave",
  holiday: "Holiday",
  doubles: "Doubles",
  // routines
  routine: "Routine",
  started: "Started",
  finished: "Finished",
  due: "Due",
  completed: "Completed",
  missed: "Missed",
  onTime: "On-time %",
  // end users
  endUser: "End user",
  employeeNumber: "Employee no.",
  entries: "Entries",
  // Named by the ladder rather than counted against a fixed level: severity names are
  // the organisation's to choose, so "Major or above" cannot be hardcoded here.
  worst: "Worst severity",
  repeatCategory: "Most common",
  lastEntry: "Last entry",
  // The daily printer log.
  day: "Day",
  assetTag: "Asset ID",
  counter: "Counter",
  pagesPerDay: "Pages per day",
  days: "Days covered",
  readBy: "Read by",
  note: "Note",
  readings: "Readings",
  share: "Share",
  printers: "Printers",
  // The daily storage log.
  volume: "Volume",
  capacity: "Size",
  percentFull: "Full",
  free: "Free",
  level: "Level",
  asOf: "As of",
  usedFirst: "Used at the start",
  usedLast: "Used at the end",
  grew: "Grew by",
  growthPerDay: "Growth per day",
  daysLeft: "Days until full",
  fullOn: "Full on",
  // Internet links.
  site: "Site",
  // Headings these reports went without.
  lastRead: "Last read",
  readAt: "Read at",
  perCartridge: "Pages per cartridge",
  resets: "Counter resets",
  lifetimePages: "Pages in its life",
  perTour: "Pages per fill",
  rated: "Rated",
  ofRated: "Of rated",
  enteredAt: "Typed at",
  correctedBy: "Corrected by",
  correctedAt: "Corrected at",
  average: "Average",
  week: "Week",
  late: "Late",
  corrected: "Corrected",
  ispLink: "Link",
  provider: "Provider",
  uptime: "Uptime",
  outages: "Outages",
  longestOutage: "Longest outage",
  daysWatched: "Days watched",
  notWatched: "Not watched",
  wentDown: "Went down",
  restoredAt: "Came back",
  lasted: "Lasted",
  cause: "Cause",
  srStatus: "SR status",
  srNumber: "SR number",
  remarks: "Remarks",
  srRaisedAt: "SR raised",
  srRaisedBy: "Raised by",
  srClosedAt: "SR closed",
  srClosedBy: "Closed by",
  srOpenFor: "Open for",
  srOutages: "Outages covered",
  srUpdates: "Updates",
  srLastUpdate: "Latest update",
  srHistory: "All updates",
  srUpdateAt: "When",
  srUpdateBy: "Who",
  srUpdateKind: "What",
  srUpdateText: "Update",
  resolved: "Resolved",
  resolvedAt: "Resolved at",
  resolvedBy: "Resolved by",
  circuitId: "Circuit ID",
  serviceId: "Service ID",
  accountId: "Account ID",
  connectionCode: "Connection code",
  linkType: "Type of link",
  linkPriority: "Main or backup",
  bandwidth: "Speed",
  planExpiry: "Plan until",
  monthlyCost: "Monthly cost",
  monitorId: "Monitor ID",
  linkStatus: "In use",
  ...Object.fromEntries(ISP_DETAIL_FIELDS.map((f) => [`link:${f.key}`, f.label])),
  srDelay: "Time to raise",
  srToFix: "From SR to fixed",
  providerContact: "Spoke to",
  resolution: "What fixed it",
  links: "Links",
  averageOutage: "Average outage",
  averageSrToFix: "Average SR to fixed",
  slaTarget: "Promised",
  slaMet: "SLA",
  noLink: "No link at all",
  // Memos.
  memoNo: "Memo no.",
  issuedOn: "Issued on",
  about: "About",
  subject: "Subject",
  issuedBy: "Issued by",
  repliedOn: "Replied on",
  outcome: "Outcome",
  notes: "Notes",
  reminders: "Reminders",
  warnings: "Warnings",
  finals: "Final warnings",
  replied: "Replied",
  improved: "Improved",
  notImproved: "Not improved",
};

/**
 * The longest window a custom range may cover, by source. Detail reports (a row per
 * entry/outage) are capped at a month so a report stays a report, not a data dump;
 * the reliability roll-up may span a year. Named presets are never capped.
 */
export const MAX_CUSTOM_RANGE_DAYS: Record<ReportSource, number> = {
  journal: 31,
  downtime: 31,
  reliability: 366,
  // A leaderboard is a whole-period ranking; a financial year is its natural span.
  leaderboard: 366,
  // Schedule reports span a month or a year of history comfortably.
  shift_roster: 366,
  shift_changes: 366,
  shift_coverage: 366,
  shift_attendance: 366,
  // Routine reports likewise.
  routine_log: 366,
  routine_compliance: 366,
  // A roll-up per person, so a year is a reasonable window. The daily view is a
  // row per person per day, which is a data dump past a month.
  dept_workload: 366,
  dept_workload_daily: 31,
  // A year, like the flat workload report: the columns are severities and
  // categories rather than days, so a long window adds rows and not width.
  dept_workload_severity: 366,
  dept_workload_category: 366,
  // The window is not what this report reads — it looks at the whole history to
  // find each person's last activity — but the range picker still has to offer
  // something, and a year matches its neighbours.
  dept_silence: 366,
  dept_irregularity: 366,
  // A year of somebody's history is the point of asking — "this keeps happening to
  // them" is not a statement about one month. The detail report is a row per entry,
  // so it is capped like the journal it is made of.
  end_user_issues: 31,
  end_user_summary: 366,
  print_log_daily: 366,
  print_log_printers: 366,
  print_log_places: 366,
  print_log_monthly: 366,
  print_log_missed: 366,
  print_log_entries: 366,
  print_log_days: 366,
  print_log_weekly: 366,
  print_log_people: 366,
  storage_log_daily: 366,
  storage_log_usage: 366,
  storage_log_growth: 366,
  storage_log_forecast: 366,
  storage_log_missed: 366,
  isp_uptime: 366,
  isp_daily: 366,
  isp_outages: 366,
  isp_sr: 366,
  isp_sr_history: 366,
  isp_providers: 366,
  isp_sla: 366,
  isp_sites: 366,
  memo_register: 366,
  memo_people: 366,
  // A cartridge's life is measured in months, and the health reports are only
  // meaningful over enough tours to see a pattern.
  part_register: 366,
  part_services: 366,
  part_consumption: 366,
  part_health: 366,
  printer_health: 366,
  part_failures: 366,
  part_workload: 366,
  part_handling: 366,
  printer_pages: 366,
  part_pages: 366,
};

/** The fixed columns for a source (journal is user-chosen; the others are fixed). */
/* --------------------------- cartridge reports ----------------------------- */

/**
 * One row per cartridge: what it is, where it is, how hard it has worked.
 *
 * No yield column: how WELL a cartridge performs is the health report's job, and
 * it needs a window while a register is a statement of now.
 */
export const PART_REGISTER_COLUMNS = [
  "cartridge",
  "model",
  "partStatus",
  "where",
  "cycles",
] as const;

/** One row per refill or repair. */
export const PART_SERVICE_COLUMNS = [
  "date",
  "cartridge",
  "serviceKind",
  "person",
  "used",
  "points",
] as const;

/** One row per consumable: how much of it went. */
export const PART_CONSUMPTION_COLUMNS = ["consumable", "unit", "quantity", "jobs"] as const;

/**
 * One row per cartridge, worst first. The report that answers "is anything
 * abnormal" for a part rather than for a machine.
 */
export const PART_HEALTH_COLUMNS = [
  "cartridge",
  "model",
  "tours",
  "failures",
  "meanPages",
  "ratedPages",
  "verdict",
] as const;

/**
 * One row per printer. A cartridge failing repeatedly is a cartridge problem;
 * three different cartridges failing in one printer is a PRINTER problem, and
 * only grouping by machine shows it.
 */
export const PRINTER_HEALTH_COLUMNS = [
  "printer",
  "printerType",
  "tours",
  "failures",
  "cartridges",
  "meanPages",
  "verdict",
] as const;

/**
 * One row per faulty return: what failed, in which machine, who took it out —
 * and the service it had been given first, with who did that.
 *
 * The question this answers is "did the work we did hold up", which no other
 * report does: the health reports aggregate and the service log stops at the
 * refill. Naming the person who serviced it is not about blame — the reversal
 * already moved the points — it is so a pattern in WHOSE refills come back is
 * visible at all, which is the only way to spot somebody who needs shown
 * something rather than docked.
 */
export const PART_FAILURE_COLUMNS = [
  "date",
  "cartridge",
  "printer",
  "lastedDays",
  "pages",
  "serviceKind",
  "servicedBy",
  "removedBy",
  "reversed",
] as const;

/**
 * One row per person: how much cartridge work they did, and how much of it came
 * back.
 *
 * `cameBack` is the column that makes this more than a tally. Twelve refills is
 * not a fact about anybody until you know whether they held up, and the same
 * number with three returns and with none describe two different technicians.
 */
/**
 * Columns for the handling report.
 *
 * `leftUnserviced` is the one the report exists for: cartridges this person took
 * out as faulty that nothing has been done to since. `swapRatio` puts it in
 * proportion — twenty removals and no services reads very differently from two.
 */
export const PART_HANDLING_COLUMNS = [
  "person",
  "installed",
  "removed",
  "removedFaulty",
  "serviced",
  "breakdown",
  "leftUnserviced",
  "swapRatio",
] as const;

export const PART_WORKLOAD_COLUMNS = [
  "person",
  "services",
  "breakdown",
  "cartridges",
  "used",
  "cameBack",
  "reversed",
] as const;

/**
 * What a machine has printed, and what it took to print it.
 *
 * `pages` is the sum of the gaps between consecutive readings, and it **stops at a
 * reset**: a printer whose counter started again has a gap that is not pages, and
 * adding it would credit the machine with everything the old one ever did. A
 * period with one reading or none has no gap to measure and says so rather than
 * showing a zero, which would read as "printed nothing".
 */
export const PRINTER_PAGES_COLUMNS = [
  "printer",
  "site",
  "pages",
  "lastRead",
  "readAt",
  "cartridges",
  "perCartridge",
  // How many times the counter was said to have started again. A printer is
  // replaced rarely; several resets in one window is almost always somebody
  // reading the wrong number off the display and waving the question away, and
  // this is where that shows without opening the machine's own history.
  "resets",
] as const;

/**
 * What a cartridge has printed — this period, and over its whole life.
 *
 * Both are sums of its tours, each tour being the difference between two readings
 * of whichever printer it was in at the time. That is the answer to "a cartridge
 * can be installed on any printer": the arithmetic is per tour, so moving between
 * machines costs nothing, and only a tour whose two readings are usable counts.
 *
 * `rated` is the model's published yield and `ofRated` the life total against it,
 * which is the figure worth acting on — a cartridge consistently finishing well
 * under its rating is being pulled early or is not being filled properly.
 */
export const PART_PAGES_COLUMNS = [
  "cartridge",
  "model",
  "tours",
  "pages",
  "lifetimePages",
  "perTour",
  "rated",
  "ofRated",
] as const;

/** `days` is how many days a reading covers: more than one where some were missed. */
export const PRINT_LOG_DAILY_COLUMNS = [
  "day",
  "printer",
  "assetTag",
  "site",
  "department",
  "counter",
  "pages",
  "days",
  "readBy",
  "note",
] as const;
export const PRINT_LOG_PRINTERS_COLUMNS = [
  "printer",
  "assetTag",
  "site",
  "department",
  "readings",
  "missed",
  "pages",
  "pagesPerDay",
  "share",
] as const;
export const PRINT_LOG_PLACES_COLUMNS = [
  "site",
  "department",
  "printers",
  "pages",
  "share",
] as const;
export const PRINT_LOG_MONTHLY_COLUMNS = [
  "month",
  "printers",
  "readings",
  "pages",
  "change",
] as const;
export const PRINT_LOG_MISSED_COLUMNS = [
  "day",
  "printer",
  "assetTag",
  "site",
  "department",
] as const;

/** `pages` is since the entry before it, whatever kind that was. */
export const PRINT_LOG_ENTRIES_COLUMNS = [
  "readAt",
  "printer",
  "assetTag",
  "site",
  "department",
  "counter",
  "pages",
  "kind",
  "readBy",
  "enteredAt",
  "correctedBy",
  "correctedAt",
  "note",
] as const;
export const PRINT_LOG_DAYS_COLUMNS = ["day", "printers", "missed", "pages", "average"] as const;
export const PRINT_LOG_WEEKLY_COLUMNS = [
  "week",
  "printers",
  "readings",
  "pages",
  "change",
] as const;
/** `late` is entries typed after the day they stand for. */
export const PRINT_LOG_PEOPLE_COLUMNS = [
  "person",
  "entries",
  "printers",
  "days",
  "late",
  "corrected",
  "resets",
] as const;

export const STORAGE_LOG_DAILY_COLUMNS = [
  "day",
  "device",
  "volume",
  "assetTag",
  "site",
  "department",
  "used",
  "capacity",
  "percentFull",
  "readBy",
  "note",
] as const;
export const STORAGE_LOG_USAGE_COLUMNS = [
  "device",
  "volume",
  "assetTag",
  "site",
  "department",
  "used",
  "capacity",
  "free",
  "percentFull",
  "level",
  "asOf",
] as const;
export const STORAGE_LOG_GROWTH_COLUMNS = [
  "device",
  "volume",
  "assetTag",
  "site",
  "department",
  "usedFirst",
  "usedLast",
  "grew",
  "growthPerDay",
] as const;
export const STORAGE_LOG_FORECAST_COLUMNS = [
  "device",
  "volume",
  "assetTag",
  "site",
  "department",
  "used",
  "capacity",
  "growthPerDay",
  "daysLeft",
  "fullOn",
] as const;
export const STORAGE_LOG_MISSED_COLUMNS = [
  "day",
  "device",
  "volume",
  "assetTag",
  "site",
  "department",
] as const;

export const ISP_UPTIME_COLUMNS = [
  "ispLink",
  "provider",
  "site",
  "uptime",
  "downtime",
  "outages",
  "longestOutage",
  "daysWatched",
] as const;
export const ISP_DAILY_COLUMNS = [
  "day",
  "ispLink",
  "provider",
  "site",
  "uptime",
  "downtime",
  "outages",
  "longestOutage",
  "notWatched",
] as const;
export const ISP_OUTAGES_COLUMNS = [
  "ispLink",
  "provider",
  "site",
  "circuitId",
  "wentDown",
  "restoredAt",
  "lasted",
  "cause",
  "resolved",
  "srNumber",
  "srStatus",
  "remarks",
] as const;
export const ISP_SR_COLUMNS = [
  "ispLink",
  "provider",
  "circuitId",
  "srNumber",
  "srStatus",
  "srRaisedAt",
  "srRaisedBy",
  "srDelay",
  "srToFix",
  "providerContact",
  "srLastUpdate",
  "srClosedAt",
  "srClosedBy",
] as const;
export const ISP_SR_HISTORY_COLUMNS = [
  "ispLink",
  "provider",
  "circuitId",
  "srNumber",
  "srUpdateAt",
  "srUpdateBy",
  "srUpdateKind",
  "srUpdateText",
  "providerContact",
] as const;

/** What else is known about a link, for the reports that have a row for one. */
const ISP_LINK_EXTRA = [
  "site",
  "circuitId",
  "serviceId",
  "accountId",
  "connectionCode",
  "linkType",
  "linkPriority",
  "bandwidth",
  "planExpiry",
  "monthlyCost",
  "slaTarget",
  "monitorId",
  "linkStatus",
  ...ISP_DETAIL_FIELDS.map((f) => `link:${f.key}`),
];
const withLink = (columns: readonly string[], ...more: string[]): string[] => [
  ...new Set([...columns, ...more, ...ISP_LINK_EXTRA]),
];
const SR_MORE = ["srNumber", "srStatus", "srRaisedAt", "srRaisedBy", "srClosedAt", "srClosedBy"];

/** Reports whose columns are chosen, with all there are. Others but the journal's are fixed. */
function choicesFor(source: ReportSource): readonly string[] | null {
  switch (source) {
    case "isp_uptime":
      return withLink(ISP_UPTIME_COLUMNS);
    case "isp_daily":
      return withLink(ISP_DAILY_COLUMNS);
    case "isp_sla":
      return withLink(ISP_SLA_COLUMNS);
    case "isp_outages":
      return withLink(ISP_OUTAGES_COLUMNS, "resolvedAt", "resolvedBy", "resolution", "srRaisedAt");
    case "isp_sr":
      return withLink(
        ISP_SR_COLUMNS,
        "srOpenFor",
        "srOutages",
        "wentDown",
        "restoredAt",
        "cause",
        "resolution",
        "srUpdates",
        "srHistory",
      );
    case "isp_sr_history":
      return withLink(ISP_SR_HISTORY_COLUMNS, ...SR_MORE);
    default:
      return null;
  }
}
export const reportColumnChoices = choicesFor;

/** What a report shows: the columns asked for, or its usual ones if none of those are its own. */
export function chosenColumns(source: ReportSource, wanted: readonly string[]): readonly string[] {
  const picked = choicesFor(source)?.filter((c) => wanted.includes(c)) ?? [];
  return picked.length > 0 ? picked : columnsForSource(source);
}

export const ISP_PROVIDERS_COLUMNS = [
  "provider",
  "links",
  "uptime",
  "downtime",
  "outages",
  "averageOutage",
  "averageSrToFix",
] as const;
export const ISP_SLA_COLUMNS = [
  "month",
  "ispLink",
  "provider",
  "slaTarget",
  "uptime",
  "downtime",
  "slaMet",
] as const;
export const ISP_SITES_COLUMNS = [
  "site",
  "links",
  "uptime",
  "noLink",
  "outages",
  "longestOutage",
] as const;

export const MEMO_REGISTER_COLUMNS = [
  "memoNo",
  "issuedOn",
  "person",
  "level",
  "about",
  "subject",
  "issuedBy",
  "status",
  "repliedOn",
  "outcome",
] as const;
export const MEMO_PEOPLE_COLUMNS = [
  "person",
  "notes",
  "reminders",
  "warnings",
  "finals",
  "replied",
  "improved",
  "notImproved",
] as const;

export function columnsForSource(source: ReportSource): readonly string[] {
  if (source === "printer_pages") return PRINTER_PAGES_COLUMNS;
  if (source === "part_pages") return PART_PAGES_COLUMNS;
  if (source === "part_workload") return PART_WORKLOAD_COLUMNS;
  if (source === "part_handling") return PART_HANDLING_COLUMNS;
  if (source === "part_failures") return PART_FAILURE_COLUMNS;
  if (source === "part_register") return PART_REGISTER_COLUMNS;
  if (source === "part_services") return PART_SERVICE_COLUMNS;
  if (source === "part_consumption") return PART_CONSUMPTION_COLUMNS;
  if (source === "part_health") return PART_HEALTH_COLUMNS;
  if (source === "printer_health") return PRINTER_HEALTH_COLUMNS;
  if (source === "downtime") return DOWNTIME_COLUMNS;
  if (source === "reliability") return RELIABILITY_COLUMNS;
  if (source === "leaderboard") return LEADERBOARD_COLUMNS;
  if (source === "shift_roster") return SHIFT_ROSTER_COLUMNS;
  if (source === "shift_changes") return SHIFT_CHANGE_COLUMNS;
  if (source === "shift_coverage") return SHIFT_COVERAGE_COLUMNS;
  if (source === "shift_attendance") return SHIFT_ATTENDANCE_COLUMNS;
  if (source === "routine_log") return ROUTINE_LOG_COLUMNS;
  if (source === "routine_compliance") return ROUTINE_COMPLIANCE_COLUMNS;
  if (source === "end_user_issues") return END_USER_ISSUE_COLUMNS;
  if (source === "end_user_summary") return END_USER_SUMMARY_COLUMNS;
  if (source === "print_log_daily") return PRINT_LOG_DAILY_COLUMNS;
  if (source === "print_log_printers") return PRINT_LOG_PRINTERS_COLUMNS;
  if (source === "print_log_places") return PRINT_LOG_PLACES_COLUMNS;
  if (source === "print_log_monthly") return PRINT_LOG_MONTHLY_COLUMNS;
  if (source === "print_log_missed") return PRINT_LOG_MISSED_COLUMNS;
  if (source === "print_log_entries") return PRINT_LOG_ENTRIES_COLUMNS;
  if (source === "print_log_days") return PRINT_LOG_DAYS_COLUMNS;
  if (source === "print_log_weekly") return PRINT_LOG_WEEKLY_COLUMNS;
  if (source === "print_log_people") return PRINT_LOG_PEOPLE_COLUMNS;
  if (source === "storage_log_daily") return STORAGE_LOG_DAILY_COLUMNS;
  if (source === "storage_log_usage") return STORAGE_LOG_USAGE_COLUMNS;
  if (source === "storage_log_growth") return STORAGE_LOG_GROWTH_COLUMNS;
  if (source === "storage_log_forecast") return STORAGE_LOG_FORECAST_COLUMNS;
  if (source === "storage_log_missed") return STORAGE_LOG_MISSED_COLUMNS;
  if (source === "isp_uptime") return ISP_UPTIME_COLUMNS;
  if (source === "isp_daily") return ISP_DAILY_COLUMNS;
  if (source === "isp_outages") return ISP_OUTAGES_COLUMNS;
  if (source === "isp_sr") return ISP_SR_COLUMNS;
  if (source === "isp_sr_history") return ISP_SR_HISTORY_COLUMNS;
  if (source === "isp_providers") return ISP_PROVIDERS_COLUMNS;
  if (source === "isp_sla") return ISP_SLA_COLUMNS;
  if (source === "isp_sites") return ISP_SITES_COLUMNS;
  if (source === "memo_register") return MEMO_REGISTER_COLUMNS;
  if (source === "memo_people") return MEMO_PEOPLE_COLUMNS;
  return REPORT_COLUMNS;
}

/**
 * The filters a report may narrow by. Every field is an id list (any-of) except
 * `kind`, which is the single issue/work switch. These map one-to-one onto the
 * journal list's whitelisted filter columns, so the report cannot filter by
 * anything the list could not.
 */
export const reportFiltersSchema = z.object({
  locationId: z.array(uuidSchema).optional(),
  departmentId: z.array(uuidSchema).optional(),
  categoryId: z.array(uuidSchema).optional(),
  authorId: z.array(z.string()).optional(),
  assigneeId: z.array(z.string()).optional(),
  severityId: z.array(uuidSchema).optional(),
  statusId: z.array(uuidSchema).optional(),
  tagId: z.array(uuidSchema).optional(),
  /**
   * The people whose cartridge work a report is narrowed to.
   *
   * Its own field rather than reusing `authorId`: a journal author and the
   * technician who refilled a cartridge are different relationships, and one
   * name for both is how a filter starts meaning two things.
   */
  personId: z.array(z.string()).optional(),
  /** Entries tagged to any of these assets — "what is Line 3 about". */
  assetId: z.array(uuidSchema).optional(),
  /** Entries tagged to any of these devices — "every issue and work log on sensor 12". */
  deviceId: z.array(uuidSchema).optional(),
  /**
   * The end users a report is narrowed to — the people the work was *about*.
   *
   * Its own field rather than folding into `personId`, for the same reason that is
   * separate from `authorId`: "who did it" and "who it happened to" are different
   * relationships, and one name for both is how a filter starts meaning two things.
   */
  endUserId: z.array(uuidSchema).optional(),
  /** The internet links a report about them is narrowed to. */
  ispLinkId: z.array(uuidSchema).optional(),
  kind: reportKindSchema.optional(),
  /** Only entries that are a recurrence of an earlier one — the "keeps happening" set. */
  recurring: z.boolean().optional(),
  /** Only entries that are not in a terminal status — the still-open / ageing set. */
  openOnly: z.boolean().optional(),
});
export type ReportFilters = z.infer<typeof reportFiltersSchema>;

/**
 * The saved shape of a report: what window, how grouped, which columns, and which
 * filters. Stored as one JSON blob on a report view, and also accepted inline on the
 * run endpoint so a view can be previewed before it is saved.
 */
export const reportDefinitionSchema = z.object({
  /** Which data the report reads. Defaults to the journal. */
  source: reportSourceSchema.default("journal"),
  range: reportRangeSchema.default("this_month"),
  /** Only read when `range` is `custom`; ignored otherwise. */
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  grouping: reportGroupingSchema.default("none"),
  /** Journal columns are user-chosen; downtime/reliability use their fixed set and
   *  ignore this. Kept as free strings so a column outside the journal set is valid. */
  columns: z
    .array(z.string())
    .min(1)
    .default([...DEFAULT_REPORT_COLUMNS]),
  filters: reportFiltersSchema.default({}),
  /** The asset a downtime/reliability report is scoped to (its whole subtree). Omit
   *  for the whole company. Ignored by the journal source, which scopes via filters. */
  assetId: uuidSchema.optional(),
  /** Reliability only: one row per month over the window (capped at a year) instead
   *  of one row per asset — a reliability trend for the chosen asset. */
  monthly: z.boolean().optional(),
  /** Reliability only: one row per device under the chosen asset (or the whole
   *  company), instead of per asset — which machine is failing, not which line. */
  byDevice: z.boolean().optional(),
  /** The department a shift-source report reads. Required by the shift_* sources. */
  departmentId: uuidSchema.nullable().optional(),
  /**
   * Irregularity only: list people whose total activity is below this.
   *
   * One by default, so the report opens on "did nothing at all" and is tightened by
   * hand from there. A number rather than a fixed rule because what counts as too
   * little differs by department, and the person reading knows their own.
   */
  irregularityThreshold: z.number().int().min(0).max(1000).optional(),
  /**
   * Silence only: list people who have logged nothing for at least this many days.
   *
   * Seven by default — a working week with nothing in it is the first thing worth a
   * second look, and shorter than that catches everybody who was on leave.
   */
  silentForDays: z.number().int().min(1).max(365).optional(),
  /**
   * Silence only: which kinds of activity count as "logging something".
   *
   * Empty or absent means all of them, which answers "who has gone completely
   * quiet". Naming one answers the narrower question the report was asked for —
   * "no journal, no tasks, no refill or service or no routines... need for each of
   * these" — because somebody doing routines and no journal entries is a different
   * problem from somebody doing nothing.
   */
  silenceKinds: z.array(z.enum(["journal", "tasks", "routines", "parts"])).optional(),
});
export type ReportDefinition = z.infer<typeof reportDefinitionSchema>;

// --- the saved view and its access ---

/**
 * Who may see (and run) a report view. The rows it returns are scoped by the
 * journal's own rules regardless — this only decides who the view is offered to.
 *   private — the owner alone
 *   company — everyone in the company who holds `reports:view`
 *   groups  — only members of the named groups (plus the owner)
 * System views are always `company`.
 */
export const REPORT_VIEW_ACCESS = ["private", "company", "groups"] as const;
export type ReportViewAccess = (typeof REPORT_VIEW_ACCESS)[number];
export const reportViewAccessSchema = z.enum(REPORT_VIEW_ACCESS);

export const REPORT_VIEW_ACCESS_LABELS: Record<ReportViewAccess, string> = {
  private: "Only me",
  company: "Everyone in the company",
  groups: "Specific groups",
};

export const reportViewSchema = z
  .object({
    id: uuidSchema,
    /** Null for a system view — it belongs to no single company and shows in all. */
    companyId: uuidSchema.nullable(),
    name: nameSchema,
    description: z.string().nullable(),
    /** Shipped view: cannot be edited or deleted, only run or cloned. */
    isSystem: z.boolean(),
    /** Who built it. Null on system views. */
    ownerId: z.string().nullable(),
    ownerName: z.string().nullable(),
    access: reportViewAccessSchema,
    /** The groups the view is shared with, when `access` is `groups`. */
    groupIds: z.array(uuidSchema).default([]),
    definition: reportDefinitionSchema,
  })
  .merge(timestampsSchema);
export type ReportView = z.infer<typeof reportViewSchema>;

const shortText = z.string().trim().max(2000);

export const createReportViewSchema = z.object({
  name: nameSchema,
  description: shortText.optional(),
  access: reportViewAccessSchema.default("private"),
  groupIds: z.array(uuidSchema).optional(),
  definition: reportDefinitionSchema,
});
export type CreateReportView = z.infer<typeof createReportViewSchema>;

export const updateReportViewSchema = z.object({
  name: nameSchema.optional(),
  description: shortText.nullable().optional(),
  access: reportViewAccessSchema.optional(),
  groupIds: z.array(uuidSchema).optional(),
  definition: reportDefinitionSchema.optional(),
});
export type UpdateReportView = z.infer<typeof updateReportViewSchema>;

/** Cloning names the copy; everything else is carried from the source. */
export const cloneReportViewSchema = z.object({ name: nameSchema });
export type CloneReportView = z.infer<typeof cloneReportViewSchema>;

// --- running a report ---

/**
 * The run request. Either name a saved `viewId`, or pass a `definition` inline (the
 * editor previewing an unsaved shape). When both are present the inline definition
 * wins, so tweaking a saved view's controls re-runs it without saving first.
 */
export const runReportSchema = z.object({
  viewId: uuidSchema.optional(),
  definition: reportDefinitionSchema.optional(),
});
export type RunReport = z.infer<typeof runReportSchema>;

/**
 * One row as it appears in a report — source-agnostic. The server pre-formats every
 * value into `cells` (keyed by column), so the table and the Excel/HTML exports just
 * print `cells[column]` whatever the source is. `reportId` is the journal entry to
 * link to when there is one (null for a reliability row, which is an asset).
 */
export const reportRowSchema = z.object({
  id: z.string(),
  reportId: uuidSchema.nullable(),
  cells: z.record(z.string(), z.string()),
});
export type ReportRow = z.infer<typeof reportRowSchema>;

/**
 * The subtotals a group (and the report as a whole) carries. Which ones are shown
 * depends on the source: the journal shows time & points, downtime shows the outage
 * minutes; a reliability report has only a count (you cannot sum an MTBF).
 */
export const reportTotalsSchema = z.object({
  count: z.number().int().nonnegative(),
  durationMinutes: z.number().nonnegative(),
  downtimeMinutes: z.number().nonnegative(),
  points: z.number().nonnegative(),
});
export type ReportTotals = z.infer<typeof reportTotalsSchema>;

export const reportGroupSchema = z.object({
  /** The grouping value's id or key; null for the single group of an ungrouped
   *  report, or for rows with no value on the grouped dimension. */
  key: z.string().nullable(),
  label: z.string(),
  rows: z.array(reportRowSchema),
  totals: reportTotalsSchema,
});
export type ReportGroup = z.infer<typeof reportGroupSchema>;

export const reportMetaSchema = z.object({
  generatedAt: z.string().datetime(),
  from: z.string().datetime(),
  /** The exclusive end of the query window (the next period's first instant). */
  to: z.string().datetime(),
  /** The last instant actually included (to − 1ms) — what the header shows, so a
   *  week reads "…– Sun" and a month "…– 31", not the next period's first day. */
  toInclusive: z.string().datetime(),
  range: reportRangeSchema,
  source: reportSourceSchema,
  grouping: reportGroupingSchema,
  /** Ordered column keys, and their labels in parallel — the renderer/export needs
   *  no source knowledge, it just prints these headers and the matching cells. */
  columns: z.array(z.string()),
  columnLabels: z.array(z.string()),
  /** The saved view this run came from, if any — for the printed header. */
  viewId: uuidSchema.nullable(),
  viewName: z.string().nullable(),
  companyName: z.string().nullable(),
  /** The asset a downtime/reliability report was scoped to, for the header. */
  assetName: z.string().nullable(),
});
export type ReportMeta = z.infer<typeof reportMetaSchema>;

export const reportResultSchema = z.object({
  meta: reportMetaSchema,
  groups: z.array(reportGroupSchema),
  totals: reportTotalsSchema,
});
export type ReportResult = z.infer<typeof reportResultSchema>;

// --- shared formatting, used by the web table and the server's Excel/HTML export ---
