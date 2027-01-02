// Author: Brijesh Dave <https://github.com/brijeshdave>
// The internet link reports, as rows for the report engine.
//
// Uptime comes from the finished days, so today is never in it. Outages come from the
// outage log, today's included.
import {
  type AuthContext,
  ISP_CAUSE_LABELS,
  ISP_DAILY_COLUMNS,
  ISP_DETAIL_FIELDS,
  ISP_OUTAGES_COLUMNS,
  ISP_PROVIDERS_COLUMNS,
  ISP_SITES_COLUMNS,
  ISP_SLA_COLUMNS,
  ISP_SR_COLUMNS,
  ISP_SR_HISTORY_COLUMNS,
  ISP_UPTIME_COLUMNS,
  type IspCause,
  OUTAGE_STATE_LABELS,
  SR_UPDATE_LABELS,
  type SrUpdateKind,
  type ReportFilters,
  type ReportRow,
  type ReportSource,
  addDays,
  formatDate,
  formatDurationMinutes,
  formatSeconds,
  outageStateOf,
} from "@reportly/shared";

import { startOfDayIn, timezoneFor } from "@/core/timezone.js";
import * as repo from "@/features/isp/repo.js";
import { groupBy, uptimeOf } from "@/features/isp/service.js";
import {
  type SrRow,
  type SrUpdateRow,
  historyOf,
  spansOf,
  srsBetween,
  srsTouched,
} from "@/features/isp/srs-repo.js";
import { siteStretches, stretches, totalsOf } from "@/features/isp/timeline.js";

const percent = (value: number | null) => (value === null ? "—" : `${value.toFixed(2)}%`);
/** Nought minutes is an answer here, unlike a missing one. */
const lasted = (seconds: number) =>
  seconds === 0 ? "0m" : formatDurationMinutes(Math.max(1, seconds / 60));
const total = <T>(rows: readonly T[], of: (row: T) => number) =>
  rows.reduce((sum, row) => sum + of(row), 0);
const srStatus = (status: string | null) =>
  status === null ? "—" : status === "closed" ? "Closed" : "Open";
const average = (values: number[]) =>
  values.length === 0 ? null : total(values, (v) => v) / values.length;
const seconds = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 1000;

/** What is known about a link, but for its login and sealed notes. */
function linkCells(link: repo.LinkRow): Record<string, string> {
  const known: Record<string, string | number | null> = {
    ispLink: link.name,
    provider: link.provider,
    site: link.locationName,
    circuitId: link.circuitId,
    serviceId: link.serviceId,
    accountId: link.accountId,
    connectionCode: link.connectionCode,
    linkType: link.linkType,
    linkPriority: link.priority && (link.priority === "backup" ? "Backup" : "Main"),
    bandwidth: link.bandwidthMbps && `${link.bandwidthMbps} Mbps`,
    planExpiry: link.planExpiry && formatDate(link.planExpiry),
    monthlyCost: link.monthlyCost,
    slaTarget: link.slaPercent && `${link.slaPercent}%`,
    monitorId: link.monitorId,
    linkStatus: link.status === "active" ? "Yes" : "Discontinued",
    ...Object.fromEntries(
      ISP_DETAIL_FIELDS.map((f) => [`link:${f.key}`, link.details[f.key] ?? null]),
    ),
  };
  return Object.fromEntries(
    Object.entries(known).map(([key, value]) => [key, value === null ? "—" : String(value)]),
  );
}

export async function ispReport(
  ctx: AuthContext,
  companyId: string,
  source: ReportSource,
  from: string,
  to: string,
  { locationId, ispLinkId }: ReportFilters,
): Promise<{ label: string; rows: ReportRow[]; columns: readonly string[] }> {
  const filter = { locationId, linkId: ispLinkId };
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
    seconds(o.startedAt, o.endedAt ?? new Date());
  const links = await repo.listLinks(ctx, companyId, filter);
  const about = new Map(links.map((l) => [l.id, linkCells(l)]));

  if (source === "isp_outages") {
    const list = (await repo.outagesBetween(ctx, companyId, start, end, filter)).reverse();
    return {
      label: "Outage log",
      columns: ISP_OUTAGES_COLUMNS,
      rows: list.map((o) =>
        row(o.id, {
          ...about.get(o.linkId),
          wentDown: when(o.startedAt),
          restoredAt: o.endedAt ? when(o.endedAt) : "Still down",
          lasted: formatSeconds(lengthOf(o)),
          cause: o.cause ? ISP_CAUSE_LABELS[o.cause as IspCause] : "—",
          resolved: OUTAGE_STATE_LABELS[outageStateOf(o)],
          resolvedAt: when(o.resolvedAt),
          resolvedBy: o.resolvedByName ?? "—",
          resolution: o.resolution ?? "",
          srNumber: o.srNumber ?? "—",
          srStatus: o.srNotNeeded ? "Not needed" : srStatus(o.srStatus),
          srRaisedAt: when(o.srRaisedAt),
          remarks: o.remarks ?? "",
        }),
      ),
    };
  }

  if (source === "isp_sr" || source === "isp_sr_history") {
    const history = source === "isp_sr_history";
    const list = await (history ? srsTouched : srsBetween)(ctx, companyId, start, end, filter);
    const ids = list.map((s) => s.id);
    const updates = new Map(groupBy(await historyOf(ids), (u) => u.srId));
    const cells = (s: SrRow) => ({
      ...about.get(s.linkId),
      srNumber: s.number ?? "—",
      srStatus: srStatus(s.status),
      srRaisedAt: when(s.raisedAt),
      srRaisedBy: s.raisedByName ?? "—",
      srClosedAt: when(s.closedAt),
      srClosedBy: s.closedByName ?? "—",
    });
    const kindOf = (u: SrUpdateRow) => SR_UPDATE_LABELS[u.kind as SrUpdateKind];
    if (history) {
      return {
        label: "Service request history",
        columns: ISP_SR_HISTORY_COLUMNS,
        rows: list.flatMap((s) =>
          updates
            .get(s.id)!
            .filter((u) => u.at >= start && u.at < end)
            .map((u) =>
              row(u.id, {
                ...cells(s),
                srUpdateAt: when(u.at),
                srUpdateBy: u.byName ?? "—",
                srUpdateKind: kindOf(u),
                srUpdateText: u.body ?? "",
                providerContact: u.contact ?? "—",
              }),
            ),
        ),
      };
    }
    const spans = new Map(groupBy(await spansOf(ids), (o) => o.srId!));
    return {
      label: "Service requests",
      columns: ISP_SR_COLUMNS,
      rows: list.map((s) => {
        // Newest first.
        const outages = spans.get(s.id) ?? [];
        const first = outages.at(-1);
        const last = outages[0];
        const said = updates.get(s.id)!;
        const causes = [...new Set(outages.flatMap((o) => (o.cause ? [o.cause] : [])))];
        return row(s.id, {
          ...cells(s),
          srDelay: first ? lasted(Math.max(0, seconds(first.startedAt, s.raisedAt))) : "—",
          srToFix: !last
            ? "—"
            : last.endedAt
              ? lasted(Math.max(0, seconds(s.raisedAt, last.endedAt)))
              : "Still down",
          srOpenFor: lasted(seconds(s.raisedAt, s.closedAt ?? new Date())),
          srOutages: String(outages.length),
          wentDown: when(first?.startedAt ?? null),
          restoredAt: last ? (last.endedAt ? when(last.endedAt) : "Still down") : "—",
          cause: causes.map((c) => ISP_CAUSE_LABELS[c as IspCause]).join(", ") || "—",
          resolution: outages.flatMap((o) => (o.resolution ? [o.resolution] : [])).join("\n"),
          providerContact: s.contact ?? "—",
          srUpdates: String(said.length),
          srLastUpdate: said.findLast((u) => u.body && u.kind !== "changed")?.body ?? "",
          srHistory: said
            .map((u) =>
              [`${when(u.at)} ${kindOf(u)}`, u.byName, u.body].filter(Boolean).join(" — "),
            )
            .join("\n"),
        });
      }),
    };
  }

  if (source === "isp_sites") {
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
          ...about.get(d.linkId),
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
          ...about.get(rows[0]!.linkId),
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
          ...about.get(id),
          ...figures(rows),
          longestOutage: lasted(Math.max(...rows.map((d) => d.longestSeconds))),
          daysWatched: String(rows.length),
        }),
      ),
  };
}
