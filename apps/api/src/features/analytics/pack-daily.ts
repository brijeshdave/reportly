// Author: Brijesh Dave <https://github.com/brijeshdave>
// The pack's sections that come from what is logged every day: printing, storage and the
// internet links.
//
// Each asks the feature's own summary, so a slide says what that feature's graphs say.
// A feature that is off, or has nothing recorded in the period, adds no card and no
// section: a slide of noughts reads as a broken system.
import {
  type AuthContext,
  ISP_CAUSE_LABELS,
  type PackIndicator,
  type PackSection,
  type PackSectionData,
  daysApart,
  formatDate,
  formatDurationMinutes,
  formatStorage,
} from "@reportly/shared";

import { isFeatureOn } from "@/core/settings/features.js";
import { asHours, indicator } from "@/features/analytics/pack-indicator.js";
import * as isp from "@/features/isp/service.js";
import * as print from "@/features/print-log/service.js";
import * as storage from "@/features/storage-log/service.js";

export interface DailySpan {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  locationId?: string;
  departmentId?: string;
}

interface Built {
  indicators: PackIndicator[];
  sections: PackSectionData[];
}

const round = (value: number, places = 1) => Number(value.toFixed(places));
const orNull = <T>(measured: boolean, value: T): T | null => (measured ? value : null);

export async function dailySections(
  ctx: AuthContext,
  companyId: string,
  wanted: readonly PackSection[],
  span: DailySpan,
): Promise<Built> {
  // The summaries take a year at most.
  if (daysApart(span.from, span.to) > 366) return { indicators: [], sections: [] };
  const sites = span.locationId ? [span.locationId] : undefined;
  const departments = span.departmentId ? [span.departmentId] : undefined;
  const parts = await Promise.all([
    wanted.includes("printing") && (await isFeatureOn("printLog", companyId))
      ? printing(ctx, companyId, span, { locationId: sites, departmentId: departments })
      : null,
    wanted.includes("storage") && (await isFeatureOn("storageLog", companyId))
      ? volumes(ctx, companyId, span, { locationId: sites, departmentId: departments })
      : null,
    // A link belongs to a site, not a department, so a pack about one leaves it out.
    wanted.includes("internet") && !departments && (await isFeatureOn("ispMonitoring", companyId))
      ? internet(ctx, companyId, span, { locationId: sites })
      : null,
  ]);
  return {
    indicators: parts.flatMap((p) => p?.indicators ?? []),
    sections: parts.flatMap((p) => p?.sections ?? []),
  };
}

async function printing(
  ctx: AuthContext,
  companyId: string,
  span: DailySpan,
  filter: Parameters<typeof print.summary>[4],
): Promise<Built | null> {
  const [now, was] = await Promise.all([
    print.summary(ctx, companyId, span.from, span.to, filter),
    print.summary(ctx, companyId, span.previousFrom, span.previousTo, filter),
  ]);
  if (now.readings === 0) return null;
  return {
    indicators: [
      indicator("pagesPrinted", "Pages printed", now.pages, orNull(was.readings > 0, was.pages), {
        higherIsBetter: false,
        hint: `Counted on ${now.printers} logged printer${now.printers === 1 ? "" : "s"}.`,
      }),
    ],
    sections: [
      {
        section: "printing",
        title: "Printing",
        series: [
          {
            key: "pagesByMonth",
            title: "Pages by month",
            description: "Twelve months, ending with this period.",
            unit: "pages",
            points: now.monthly,
            line: true,
          },
          {
            key: "pagesByPrinter",
            title: "Pages by printer",
            description: "The busiest printers.",
            unit: "pages",
            points: now.byPrinter,
          },
          {
            key: "pagesBySite",
            title: "Pages by site",
            description: "Where the paper goes.",
            unit: "pages",
            points: now.bySite,
          },
          {
            key: "pagesByDepartment",
            title: "Pages by department",
            description: "By the department each printer belongs to.",
            unit: "pages",
            points: now.byDepartment,
          },
        ],
      },
    ],
  };
}

async function volumes(
  ctx: AuthContext,
  companyId: string,
  span: DailySpan,
  filter: Parameters<typeof storage.summary>[4],
): Promise<Built | null> {
  const [now, was] = await Promise.all([
    storage.summary(ctx, companyId, span.from, span.to, filter),
    storage.summary(ctx, companyId, span.previousFrom, span.previousTo, filter),
  ]);
  if (now.volumes.length === 0) return null;
  const full = (s: typeof now) =>
    s.capacityGb > 0 ? round((s.usedGb / s.capacityGb) * 100) : null;
  const high = (s: typeof now) => s.volumes.filter((v) => v.level !== "ok").length;
  const nameOf = (v: (typeof now.volumes)[number]) => `${v.deviceName} ${v.name}`;
  return {
    indicators: [
      indicator("storageUsed", "Storage used", full(now), full(was), {
        unit: "%",
        higherIsBetter: false,
        hint: `${formatStorage(now.usedGb)} of ${formatStorage(now.capacityGb)}, at the last reading.`,
      }),
      indicator(
        "volumesHigh",
        "Volumes past a limit",
        high(now),
        orNull(was.volumes.length > 0, high(was)),
        { higherIsBetter: false, hint: "At or over their own warning level." },
      ),
    ],
    sections: [
      {
        section: "storage",
        title: "Storage",
        series: [
          {
            key: "volumesFull",
            title: "How full each volume is",
            description: "At its last reading in the period.",
            unit: "%",
            points: now.volumes.map((v) => ({ label: nameOf(v), value: round(v.percent) })),
          },
          {
            key: "volumesGrowing",
            title: "Filling fastest",
            description: "GB a day, over the last 30 days of readings.",
            unit: "GB a day",
            points: now.volumes
              .filter((v) => (v.perDayGb ?? 0) > 0)
              .sort((a, b) => b.perDayGb! - a.perDayGb!)
              .map((v) => ({ label: nameOf(v), value: round(v.perDayGb!) })),
          },
        ],
        table: {
          title: "First to run out",
          columns: ["Volume", "Used", "Size", "Full", "Days left"],
          rows: now.volumes
            .filter((v) => v.daysLeft !== null)
            .sort((a, b) => a.daysLeft! - b.daysLeft!)
            .slice(0, 8)
            .map((v) => [
              nameOf(v),
              formatStorage(v.usedGb),
              formatStorage(v.capacityGb),
              `${round(v.percent)}%`,
              String(v.daysLeft),
            ]),
        },
      },
    ],
  };
}

async function internet(
  ctx: AuthContext,
  companyId: string,
  span: DailySpan,
  filter: Parameters<typeof isp.summary>[4],
): Promise<Built | null> {
  const [now, was, outages] = await Promise.all([
    isp.summary(ctx, companyId, span.from, span.to, filter),
    isp.summary(ctx, companyId, span.previousFrom, span.previousTo, filter),
    isp.outages(ctx, companyId, span.from, span.to, filter),
  ]);
  if (now.uptime === null && now.outages === 0) return null;
  const watched = was.uptime !== null || was.outages > 0;
  const uptime = (s: typeof now) => (s.uptime === null ? null : round(s.uptime, 2));
  const SR = { raised: "Raised", "not-needed": "Not needed" };
  return {
    indicators: [
      indicator("internetUptime", "Internet uptime", uptime(now), uptime(was), {
        unit: "%",
        hint: "Every link together, over the days that have finished.",
      }),
      indicator("internetOutages", "Internet outages", now.outages, orNull(watched, was.outages), {
        higherIsBetter: false,
        hint: "Times any link went down.",
      }),
      indicator(
        "internetDowntime",
        "Internet downtime",
        orNull(now.uptime !== null, asHours(now.downMinutes)),
        orNull(was.uptime !== null, asHours(was.downMinutes)),
        { unit: "h", higherIsBetter: false, hint: "Added up over every link, backups included." },
      ),
    ],
    sections: [
      {
        section: "internet",
        title: "Internet links",
        series: [
          {
            key: "internetUptimeByDay",
            title: "Uptime by day",
            description: "Every link together.",
            unit: "%",
            points: now.daily.map((p) => ({ label: p.label, value: round(p.value, 2) })),
            line: true,
          },
          {
            key: "internetDownByLink",
            title: "Downtime by link",
            description: "Which connection lost the time.",
            unit: "min",
            points: now.downByLink,
          },
          {
            key: "internetDownByProvider",
            title: "Downtime by provider",
            description: "Who to raise it with.",
            unit: "min",
            points: now.downByProvider,
          },
          {
            key: "internetCauses",
            title: "Why they went down",
            description: "As recorded on each outage.",
            unit: "outages",
            points: now.byCause,
          },
        ],
        table: {
          title: "Longest outages",
          columns: ["Link", "Provider", "Day", "Lasted", "Cause", "SR"],
          rows: [...outages]
            .sort((a, b) => b.minutes - a.minutes)
            .slice(0, 8)
            .map((o) => [
              o.linkName,
              o.provider,
              formatDate(o.startedAt),
              o.endedAt ? formatDurationMinutes(Math.max(1, o.minutes)) : "Still down",
              o.cause ? ISP_CAUSE_LABELS[o.cause] : "Not said",
              o.srNumber ?? (o.srStatus ? SR[o.srStatus] : "None"),
            ]),
        },
      },
    ],
  };
}
