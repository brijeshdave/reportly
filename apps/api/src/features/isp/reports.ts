// Author: Brijesh Dave <https://github.com/brijeshdave>
// The seven internet link reports, as rows for the report engine.
//
// Uptime comes from the finished days, so today is never in it. Outages come from the
// outage log, today's included.
import {
  type AuthContext,
  ISP_CAUSE_LABELS,
  ISP_DAILY_COLUMNS,
  ISP_OUTAGES_COLUMNS,
  ISP_PROVIDERS_COLUMNS,
  ISP_SITES_COLUMNS,
  ISP_SLA_COLUMNS,
  ISP_SR_COLUMNS,
  ISP_UPTIME_COLUMNS,
  type IspCause,
  type ReportFilters,
  type ReportRow,
  type ReportSource,
  addDays,
  formatDate,
  formatDurationMinutes,
} from "@reportly/shared";

import { startOfDayIn, timezoneFor } from "@/core/timezone.js";
import * as repo from "@/features/isp/repo.js";
import { groupBy, uptimeOf } from "@/features/isp/service.js";
import { siteStretches, stretches, totalsOf } from "@/features/isp/timeline.js";

const percent = (value: number | null) => (value === null ? "—" : `${value.toFixed(2)}%`);
/** Nought minutes is an answer here, unlike a missing one. */
const lasted = (seconds: number) =>
  seconds === 0 ? "0m" : formatDurationMinutes(Math.max(1, seconds / 60));
const total = <T>(rows: readonly T[], of: (row: T) => number) =>
  rows.reduce((sum, row) => sum + of(row), 0);
const average = (values: number[]) =>
  values.length === 0 ? null : total(values, (v) => v) / values.length;
const SR = { raised: "Raised", "not-needed": "Not needed" } as Record<string, string>;

export async function ispReport(
  ctx: AuthContext,
  companyId: string,
  source: ReportSource,
  from: string,
  to: string,
  { locationId }: ReportFilters,
): Promise<{ label: string; rows: ReportRow[]; columns: readonly string[] }> {
  const filter = { locationId };
  const timeZone = await timezoneFor(companyId);
  const start = startOfDayIn(from, timeZone);
  const end = startOfDayIn(addDays(to, 1), timeZone);
  const row = (id: string, cells: Record<string, string>): ReportRow => ({
    id,
    reportId: null,
    cells,
  });
  const when = (at: Date | null) =>
    at === null
      ? "—"
      : new Intl.DateTimeFormat("en-GB", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
          timeZone,
        })
          .format(at)
          .replace(/\//g, "-")
          .replace(",", "");
  const lengthOf = (o: { startedAt: Date; endedAt: Date | null }) =>
    ((o.endedAt ?? new Date()).getTime() - o.startedAt.getTime()) / 1000;

  if (source === "isp_outages" || source === "isp_sr") {
    const list = (await repo.outagesBetween(ctx, companyId, start, end, filter)).reverse();
    if (source === "isp_outages") {
      return {
        label: "Outage log",
        columns: ISP_OUTAGES_COLUMNS,
        rows: list.map((o) =>
          row(o.id, {
            ispLink: o.linkName,
            provider: o.provider,
            site: o.locationName ?? "—",
            wentDown: when(o.startedAt),
            restoredAt: o.endedAt ? when(o.endedAt) : "Still down",
            lasted: lasted(lengthOf(o)),
            cause: o.cause ? ISP_CAUSE_LABELS[o.cause as IspCause] : "—",
            srStatus: o.srStatus ? SR[o.srStatus]! : "—",
            srNumber: o.srNumber ?? "—",
            remarks: o.remarks ?? "",
          }),
        ),
      };
    }
    return {
      label: "Service requests",
      columns: ISP_SR_COLUMNS,
      rows: list
        .filter((o) => o.srStatus === "raised")
        .map((o) =>
          row(o.id, {
            ispLink: o.linkName,
            provider: o.provider,
            wentDown: when(o.startedAt),
            srNumber: o.srNumber ?? "—",
            srRaisedAt: when(o.srRaisedAt),
            srDelay: lasted(Math.max(0, (o.srRaisedAt!.getTime() - o.startedAt.getTime()) / 1000)),
            srToFix: o.endedAt
              ? lasted(Math.max(0, (o.endedAt.getTime() - o.srRaisedAt!.getTime()) / 1000))
              : "Still down",
            providerContact: o.providerContact ?? "—",
            providerResponse: o.providerResponse ?? "",
            resolution: o.resolution ?? "",
          }),
        ),
    };
  }

  if (source === "isp_sites") {
    const links = await repo.listLinks(ctx, companyId, filter);
    // Never past now: tomorrow is not up just because today is.
    const until = new Date(Math.min(end.getTime(), Date.now()));
    const points = await repo.pointsFor(
      links.map((l) => l.id),
      start,
      end,
    );
    return {
      label: "Site availability",
      columns: ISP_SITES_COLUMNS,
      rows: groupBy(links, (l) => l.locationName ?? "No site").flatMap(([site, list]) => {
        const t = totalsOf(
          siteStretches(list.map((l) => stretches(points.get(l.id)!, start, until))),
        );
        if (t.upSeconds + t.downSeconds === 0) return [];
        return [
          row(site, {
            site,
            links: String(list.filter((l) => l.status === "active").length),
            uptime: percent(uptimeOf([t])),
            noLink: lasted(t.downSeconds),
            outages: String(t.outages),
            longestOutage: lasted(t.longestSeconds),
          }),
        ];
      }),
    };
  }

  const days = await repo.daysBetween(ctx, companyId, from, to, filter);
  const figures = (rows: repo.DayRow[]) => ({
    uptime: percent(uptimeOf(rows)),
    downtime: lasted(total(rows, (d) => d.downSeconds)),
    outages: String(total(rows, (d) => d.outages)),
  });

  if (source === "isp_daily") {
    return {
      label: "Daily uptime",
      columns: ISP_DAILY_COLUMNS,
      rows: days.map((d) =>
        row(`${d.linkId}:${d.day}`, {
          day: formatDate(d.day),
          ispLink: d.name,
          provider: d.provider,
          site: d.locationName ?? "—",
          ...figures([d]),
          longestOutage: lasted(d.longestSeconds),
          notWatched: lasted(d.unknownSeconds),
        }),
      ),
    };
  }

  if (source === "isp_providers") {
    const list = await repo.outagesBetween(ctx, companyId, start, end, filter);
    return {
      label: "Provider comparison",
      columns: ISP_PROVIDERS_COLUMNS,
      rows: groupBy(days, (d) => d.provider)
        .sort(([, a], [, b]) => (uptimeOf(b) ?? 0) - (uptimeOf(a) ?? 0))
        .map(([provider, rows]) => {
          const ended = list.filter((o) => o.provider === provider && o.endedAt);
          const fixed = ended.filter((o) => o.srRaisedAt);
          const mean = average(ended.map(lengthOf));
          const toFix = average(
            fixed.map((o) => Math.max(0, (o.endedAt!.getTime() - o.srRaisedAt!.getTime()) / 1000)),
          );
          return row(provider, {
            provider,
            links: String(new Set(rows.map((d) => d.linkId)).size),
            ...figures(rows),
            averageOutage: mean === null ? "—" : lasted(mean),
            averageSrToFix: toFix === null ? "—" : lasted(toFix),
          });
        }),
    };
  }

  if (source === "isp_sla") {
    return {
      label: "SLA by month",
      columns: ISP_SLA_COLUMNS,
      rows: groupBy(
        days.filter((d) => d.slaPercent !== null),
        (d) => `${d.day.slice(0, 7)}|${d.linkId}`,
      ).map(([key, rows]) => {
        const uptime = uptimeOf(rows);
        const target = rows[0]!.slaPercent!;
        return row(key, {
          month: key.slice(0, 7),
          ispLink: rows[0]!.name,
          provider: rows[0]!.provider,
          slaTarget: `${target}%`,
          uptime: percent(uptime),
          downtime: figures(rows).downtime,
          slaMet: uptime === null ? "—" : uptime >= target ? "Met" : "Missed",
        });
      }),
    };
  }

  return {
    label: "Uptime by link",
    columns: ISP_UPTIME_COLUMNS,
    rows: groupBy(days, (d) => d.linkId)
      .sort(([, a], [, b]) => (uptimeOf(a) ?? 0) - (uptimeOf(b) ?? 0))
      .map(([id, rows]) =>
        row(id, {
          ispLink: rows[0]!.name,
          provider: rows[0]!.provider,
          site: rows[0]!.locationName ?? "—",
          ...figures(rows),
          longestOutage: lasted(Math.max(...rows.map((d) => d.longestSeconds))),
          daysWatched: String(rows.length),
        }),
      ),
  };
}
