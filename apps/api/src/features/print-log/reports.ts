// Author: Brijesh Dave <https://github.com/brijeshdave>
// The print log reports, as rows for the report engine.
import {
  type AuthContext,
  PRINT_LOG_DAILY_COLUMNS,
  PRINT_LOG_DAYS_COLUMNS,
  PRINT_LOG_ENTRIES_COLUMNS,
  PRINT_LOG_MISSED_COLUMNS,
  PRINT_LOG_MONTHLY_COLUMNS,
  PRINT_LOG_PEOPLE_COLUMNS,
  PRINT_LOG_PLACES_COLUMNS,
  PRINT_LOG_PRINTERS_COLUMNS,
  PRINT_LOG_WEEKLY_COLUMNS,
  type ReportFilters,
  type ReportRow,
  type ReportSource,
  addDays,
  civilDay,
  formatDate,
  isoWeekday,
} from "@reportly/shared";

import { timezoneFor } from "@/core/timezone.js";
import type { Entry, PrinterPrints } from "@/features/print-log/service.js";
import * as printLog from "@/features/print-log/service.js";

const number = (value: number) => value.toLocaleString("en-US");
const sum = (values: (number | null)[]) =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);
const share = (part: number, whole: number) =>
  whole === 0 ? "—" : `${((part / whole) * 100).toFixed(1)}%`;

/** An instant by the company's clock, which is not the server's. */
const momentIn = (at: Date, timeZone: string) =>
  `${formatDate(civilDay(at, timeZone))} ${at.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" })}`;

/** Where a counter was typed, as the report says it. */
const KINDS: Record<string, string> = {
  daily: "Daily sheet",
  manual: "Device page",
  install: "Cartridge in",
  removal: "Cartridge out",
  reset: "Counter reset",
};

/** Pages, readings and printers under a key made from the day, in order. */
function byPeriod(printers: PrinterPrints[], keyOf: (day: string) => string) {
  const periods = new Map<string, { pages: number; readings: number; printers: Set<string> }>();
  for (const { deviceId, days } of printers) {
    for (const d of days) {
      const key = keyOf(d.day);
      const period = periods.get(key) ?? { pages: 0, readings: 0, printers: new Set() };
      period.pages += d.pages ?? 0;
      period.readings += 1;
      period.printers.add(deviceId);
      periods.set(key, period);
    }
  }
  return [...periods].sort(([a], [b]) => a.localeCompare(b));
}

export interface PrintLogReport {
  label: string;
  rows: ReportRow[];
  columns: readonly string[];
}

export async function printLogReport(
  ctx: AuthContext,
  companyId: string,
  source: ReportSource,
  from: string,
  to: string,
  filters: ReportFilters,
): Promise<PrintLogReport> {
  const row = (id: string, cells: Record<string, string>): ReportRow => ({
    id,
    reportId: null,
    cells,
  });

  const timeZone = await timezoneFor(companyId);
  if (source === "print_log_missed") {
    const days = await printLog.missed(ctx, companyId, from, to, filters);
    return {
      label: "Missed readings",
      columns: PRINT_LOG_MISSED_COLUMNS,
      rows: days
        .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name))
        .map((m) =>
          row(`${m.deviceId}:${m.day}`, {
            day: formatDate(m.day),
            printer: m.name,
            assetTag: m.assetTag ?? "—",
            site: m.locationName ?? "—",
            department: m.departmentName ?? "—",
          }),
        ),
    };
  }

  if (source === "print_log_entries") {
    const entries = await printLog.entries(ctx, companyId, from, to, filters);
    return {
      label: "Every counter entry",
      columns: PRINT_LOG_ENTRIES_COLUMNS,
      rows: entries.map((e) =>
        row(e.id, {
          readAt: formatDate(e.day),
          printer: e.name,
          assetTag: e.assetTag ?? "—",
          site: e.locationName ?? "—",
          department: e.departmentName ?? "—",
          counter: number(e.pages),
          pages: e.printed === null ? "—" : number(e.printed),
          kind:
            e.source === "reset" && e.setFrom !== null
              ? `Counter set from ${number(e.setFrom)} to ${number(e.pages)}`
              : (KINDS[e.source] ?? e.source),
          readBy: e.readByName ?? "—",
          enteredAt: momentIn(e.createdAt, timeZone),
          correctedBy: e.correctedByName ?? "",
          correctedAt: e.correctedAt ? momentIn(e.correctedAt, timeZone) : "",
          note: e.note ?? "",
        }),
      ),
    };
  }

  if (source === "print_log_people") {
    const people = new Map<string, Entry[]>();
    for (const entry of await printLog.entries(ctx, companyId, from, to, filters)) {
      const key = entry.readBy ?? "";
      people.set(key, [...(people.get(key) ?? []), entry]);
    }
    return {
      label: "Counter entries by person",
      columns: PRINT_LOG_PEOPLE_COLUMNS,
      rows: [...people]
        .sort(([, a], [, b]) => b.length - a.length)
        .map(([id, entries]) =>
          row(id || "nobody", {
            person: entries[0]!.readByName ?? "Not recorded",
            entries: number(entries.length),
            printers: String(new Set(entries.map((e) => e.deviceId)).size),
            days: String(new Set(entries.map((e) => e.day)).size),
            late: String(entries.filter((e) => e.late).length),
            corrected: String(entries.filter((e) => e.correctedAt).length),
            resets: String(entries.filter((e) => e.source === "reset").length),
          }),
        ),
    };
  }

  const printers = await printLog.prints(ctx, companyId, from, to, filters);
  const all = sum(printers.flatMap((p) => p.days.map((d) => d.pages)));

  if (source === "print_log_daily") {
    return {
      label: "Daily print log",
      columns: PRINT_LOG_DAILY_COLUMNS,
      rows: printers
        .flatMap((p) => p.days.map((d) => ({ p, d })))
        .sort((a, b) => a.d.day.localeCompare(b.d.day) || a.p.name.localeCompare(b.p.name))
        .map(({ p, d }) =>
          row(`${p.deviceId}:${d.day}`, {
            day: formatDate(d.day),
            printer: p.name,
            assetTag: p.assetTag ?? "—",
            site: p.locationName ?? "—",
            department: p.departmentName ?? "—",
            counter: number(d.counter),
            pages: d.pages === null ? "—" : number(d.pages),
            days: d.days === null ? "—" : String(d.days),
            readBy: d.readByName ?? "—",
            note: d.note ?? "",
          }),
        ),
    };
  }

  if (source === "print_log_places") {
    const places = new Map<
      string,
      { site: string; department: string; ids: number; pages: number }
    >();
    for (const p of printers) {
      const site = p.locationName ?? "No site";
      const department = p.departmentName ?? "No department";
      const key = JSON.stringify([site, department]);
      const place = places.get(key) ?? { site, department, ids: 0, pages: 0 };
      place.ids += 1;
      place.pages += sum(p.days.map((d) => d.pages));
      places.set(key, place);
    }
    return {
      label: "Pages by site and department",
      columns: PRINT_LOG_PLACES_COLUMNS,
      rows: [...places]
        .sort(([, a], [, b]) => b.pages - a.pages)
        .map(([key, p]) =>
          row(key, {
            site: p.site,
            department: p.department,
            printers: String(p.ids),
            pages: number(p.pages),
            share: share(p.pages, all),
          }),
        ),
    };
  }

  if (source === "print_log_monthly" || source === "print_log_weekly") {
    const weekly = source === "print_log_weekly";
    const sorted = byPeriod(printers, (day) =>
      weekly ? addDays(day, 1 - isoWeekday(day)) : day.slice(0, 7),
    );
    return {
      label: weekly ? "Pages week by week" : "Pages month by month",
      columns: weekly ? PRINT_LOG_WEEKLY_COLUMNS : PRINT_LOG_MONTHLY_COLUMNS,
      rows: sorted.map(([key, m], i) => {
        const before = sorted[i - 1]?.[1].pages;
        const change = before ? ((m.pages - before) / before) * 100 : null;
        return row(key, {
          // A week goes by the Monday it starts on.
          ...(weekly ? { week: formatDate(key) } : { month: key }),
          printers: String(m.printers.size),
          readings: number(m.readings),
          pages: number(m.pages),
          change: change === null ? "—" : `${change >= 0 ? "+" : ""}${change.toFixed(1)}%`,
        });
      }),
    };
  }

  if (source === "print_log_days") {
    const missedOn = new Map<string, number>();
    for (const { day } of await printLog.missed(ctx, companyId, from, to, filters, printers)) {
      missedOn.set(day, (missedOn.get(day) ?? 0) + 1);
    }
    const read = new Map(byPeriod(printers, (day) => day));
    return {
      label: "Pages day by day",
      columns: PRINT_LOG_DAYS_COLUMNS,
      rows: [...new Set([...read.keys(), ...missedOn.keys()])].sort().map((day) => {
        const { pages, readings } = read.get(day) ?? { pages: 0, readings: 0 };
        return row(day, {
          day: formatDate(day),
          printers: String(readings),
          missed: String(missedOn.get(day) ?? 0),
          pages: number(pages),
          average: readings === 0 ? "—" : number(Math.round(pages / readings)),
        });
      }),
    };
  }

  const gaps = await printLog.missed(ctx, companyId, from, to, filters, printers);
  const missedBy = new Map<string, number>();
  for (const { deviceId } of gaps) missedBy.set(deviceId, (missedBy.get(deviceId) ?? 0) + 1);
  return {
    label: "Pages by printer",
    columns: PRINT_LOG_PRINTERS_COLUMNS,
    rows: printers
      .map((p) => ({
        p,
        pages: sum(p.days.map((d) => d.pages)),
        // Days the pages were printed over, so a missed day does not raise the average.
        over: sum(p.days.map((d) => (d.pages === null ? 0 : d.days))),
      }))
      .sort((a, b) => b.pages - a.pages)
      .map(({ p, pages, over }) =>
        row(p.deviceId, {
          printer: p.name,
          assetTag: p.assetTag ?? "—",
          site: p.locationName ?? "—",
          department: p.departmentName ?? "—",
          readings: String(p.days.length),
          missed: String(missedBy.get(p.deviceId) ?? 0),
          pages: number(pages),
          pagesPerDay: over === 0 ? "—" : number(Math.round(pages / over)),
          share: share(pages, all),
        }),
      ),
  };
}
