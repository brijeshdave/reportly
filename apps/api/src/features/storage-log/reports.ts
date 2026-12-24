// Author: Brijesh Dave <https://github.com/brijeshdave>
// The five storage log reports, as rows for the report engine.
import {
  type AuthContext,
  type ReportFilters,
  type ReportRow,
  type ReportSource,
  STORAGE_LOG_DAILY_COLUMNS,
  STORAGE_LOG_FORECAST_COLUMNS,
  STORAGE_LOG_GROWTH_COLUMNS,
  STORAGE_LOG_MISSED_COLUMNS,
  STORAGE_LOG_USAGE_COLUMNS,
  addDays,
  formatDate,
  formatStorage,
  percentUsed,
} from "@reportly/shared";

import * as storageLog from "@/features/storage-log/service.js";

const percent = (value: number) => `${value.toFixed(1)}%`;
const signed = (gb: number) => `${gb > 0 ? "+" : ""}${formatStorage(gb)}`;
const LEVELS = { ok: "OK", warning: "Warning", critical: "Critical" };
/** Past this a straight line says nothing worth planning on. */
const FORECAST_LIMIT_DAYS = 1095;

export async function storageLogReport(
  ctx: AuthContext,
  companyId: string,
  source: ReportSource,
  from: string,
  to: string,
  filters: ReportFilters,
): Promise<{ label: string; rows: ReportRow[]; columns: readonly string[] }> {
  const row = (id: string, cells: Record<string, string>): ReportRow => ({
    id,
    reportId: null,
    cells,
  });
  const where = (v: {
    deviceName: string;
    name: string;
    assetTag: string | null;
    locationName: string | null;
    departmentName: string | null;
  }) => ({
    device: v.deviceName,
    volume: v.name,
    assetTag: v.assetTag ?? "—",
    site: v.locationName ?? "—",
    department: v.departmentName ?? "—",
  });

  if (source === "storage_log_missed") {
    const days = await storageLog.missed(ctx, companyId, from, to, filters);
    return {
      label: "Missed storage readings",
      columns: STORAGE_LOG_MISSED_COLUMNS,
      rows: days
        .sort((a, b) => a.day.localeCompare(b.day))
        .map((m) => row(`${m.id}:${m.day}`, { day: formatDate(m.day), ...where(m) })),
    };
  }

  const read = await storageLog.history(ctx, companyId, from, to, filters);

  if (source === "storage_log_daily") {
    return {
      label: "Daily storage log",
      columns: STORAGE_LOG_DAILY_COLUMNS,
      rows: read
        .flatMap((v) => v.readings.map((r) => ({ v, r })))
        .sort((a, b) => a.r.day.localeCompare(b.r.day))
        .map(({ v, r }) =>
          row(r.id, {
            day: formatDate(r.day),
            ...where(v),
            used: formatStorage(r.usedGb),
            capacity: formatStorage(r.capacityGb),
            percentFull: percent(percentUsed(r.usedGb, r.capacityGb)),
            readBy: r.readByName ?? "—",
            note: r.note ?? "",
          }),
        ),
    };
  }

  const usage = read.map((v) => ({ v, u: storageLog.usageOf(v) }));

  if (source === "storage_log_growth") {
    return {
      label: "Storage growth",
      columns: STORAGE_LOG_GROWTH_COLUMNS,
      rows: usage
        .map(({ v, u }) => ({ v, u, grew: u.usedGb - v.readings[0]!.usedGb }))
        .sort((a, b) => b.grew - a.grew)
        .map(({ v, u, grew }) =>
          row(v.id, {
            ...where(v),
            usedFirst: formatStorage(v.readings[0]!.usedGb),
            usedLast: formatStorage(u.usedGb),
            grew: v.readings.length < 2 ? "—" : signed(grew),
            growthPerDay: u.perDayGb === null ? "—" : signed(u.perDayGb),
          }),
        ),
    };
  }

  if (source === "storage_log_forecast") {
    const soonest = (days: number | null) => days ?? Number.POSITIVE_INFINITY;
    return {
      label: "Storage forecast",
      columns: STORAGE_LOG_FORECAST_COLUMNS,
      rows: usage
        .sort((a, b) =>
          a.u.daysLeft === b.u.daysLeft
            ? b.u.percent - a.u.percent
            : soonest(a.u.daysLeft) - soonest(b.u.daysLeft),
        )
        .map(({ v, u }) => {
          const far = u.daysLeft !== null && u.daysLeft > FORECAST_LIMIT_DAYS;
          return row(v.id, {
            ...where(v),
            used: formatStorage(u.usedGb),
            capacity: formatStorage(u.capacityGb),
            growthPerDay: u.perDayGb === null ? "—" : signed(u.perDayGb),
            daysLeft:
              u.daysLeft === null
                ? u.perDayGb === null
                  ? "Not enough readings"
                  : "Not filling up"
                : far
                  ? "Over 3 years"
                  : String(u.daysLeft),
            fullOn: u.daysLeft === null || far ? "—" : formatDate(addDays(u.day, u.daysLeft)),
          });
        }),
    };
  }

  return {
    label: "Storage usage",
    columns: STORAGE_LOG_USAGE_COLUMNS,
    rows: usage
      .sort((a, b) => b.u.percent - a.u.percent)
      .map(({ v, u }) =>
        row(v.id, {
          ...where(v),
          used: formatStorage(u.usedGb),
          capacity: formatStorage(u.capacityGb),
          free: formatStorage(u.capacityGb - u.usedGb),
          percentFull: percent(u.percent),
          level: LEVELS[u.level],
          asOf: formatDate(u.day),
        }),
      ),
  };
}
