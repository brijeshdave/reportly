// Author: Brijesh Dave <https://github.com/brijeshdave>
// The five print log reports, as rows for the report engine.
import {
  type AuthContext,
  PRINT_LOG_DAILY_COLUMNS,
  PRINT_LOG_MISSED_COLUMNS,
  PRINT_LOG_MONTHLY_COLUMNS,
  PRINT_LOG_PLACES_COLUMNS,
  PRINT_LOG_PRINTERS_COLUMNS,
  type ReportFilters,
  type ReportRow,
  type ReportSource,
  formatDate,
} from "@reportly/shared";

import * as printLog from "@/features/print-log/service.js";

const number = (value: number) => value.toLocaleString("en-US");
const sum = (values: (number | null)[]) =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);
const share = (part: number, whole: number) =>
  whole === 0 ? "—" : `${((part / whole) * 100).toFixed(1)}%`;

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

  if (source === "print_log_monthly") {
    const months = new Map<string, { pages: number; readings: number; printers: Set<string> }>();
    for (const p of printers) {
      for (const d of p.days) {
        const key = d.day.slice(0, 7);
        const month = months.get(key) ?? { pages: 0, readings: 0, printers: new Set() };
        month.pages += d.pages ?? 0;
        month.readings += 1;
        month.printers.add(p.deviceId);
        months.set(key, month);
      }
    }
    const sorted = [...months].sort(([a], [b]) => a.localeCompare(b));
    return {
      label: "Pages month by month",
      columns: PRINT_LOG_MONTHLY_COLUMNS,
      rows: sorted.map(([key, m], i) => {
        const before = sorted[i - 1]?.[1].pages;
        const change = before ? ((m.pages - before) / before) * 100 : null;
        return row(key, {
          month: key,
          printers: String(m.printers.size),
          readings: number(m.readings),
          pages: number(m.pages),
          change: change === null ? "—" : `${change >= 0 ? "+" : ""}${change.toFixed(1)}%`,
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
