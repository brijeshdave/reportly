// Author: Brijesh Dave <https://github.com/brijeshdave>
// Uptime day by day, and where, why and when the links went down.
import { type ChartPoint, formatDate, formatDurationMinutes } from "@reportly/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Activity, Clock, Globe, TriangleAlert } from "lucide-react";

import { ChartFrame } from "@/components/charts/chart-frame.js";
import { RankedBarChart, SingleTrendChart } from "@/components/charts/charts.js";
import { SpanFilter, useSpan } from "@/components/span-filter.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { EmptyState, StatCard } from "@/components/ui/primitives.js";
import { fetchIspSummary } from "@/services/isp.js";

const hours = (rows: ChartPoint[]) =>
  rows.map((r) => ({ label: r.label, value: Math.round((r.value / 60) * 10) / 10 }));
const hourOf = (hour: string) => `${hour.padStart(2, "0")}:00`;

export function IspTrends() {
  const span = useSpan();
  const { from, to, locationId } = span;
  const summary = useQuery({
    queryKey: ["isp", "summary", from, to, locationId],
    queryFn: () => fetchIspSummary({ from, to, locationId: locationId || undefined }),
    enabled: span.usable,
    placeholderData: keepPreviousData,
  });
  const data = summary.data;
  const table = (rows: ChartPoint[], name: string) =>
    rows.map((r) => ({ label: r.label, values: [{ name, value: r.value }] }));
  const ranked = (title: string, column: string, unit: string, rows: ChartPoint[]) => (
    <ChartFrame title={title} window={span.label} columns={[column, unit]} rows={table(rows, unit)}>
      <RankedBarChart data={rows} unit={unit.toLowerCase()} />
    </ChartFrame>
  );
  const daily = (data?.daily ?? []).map((p) => ({ ...p, value: Math.round(p.value * 100) / 100 }));

  return (
    <div className="flex flex-col gap-4 pt-6">
      <SpanFilter span={span} busy={summary.isFetching} />
      {summary.error ? <ErrorAlert error={summary.error} /> : null}
      {data && data.uptime === null && data.outages === 0 ? (
        <EmptyState
          icon={Globe}
          title="Nothing watched in this span"
          description="Uptime appears the day after a link's first signal."
        />
      ) : null}
      {data && (data.uptime !== null || data.outages > 0) ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={Activity}
              label="Uptime"
              value={data.uptime === null ? "—" : `${data.uptime.toFixed(2)}%`}
              hint="Finished days only"
            />
            <StatCard
              icon={Clock}
              label="Time down"
              value={data.downMinutes === 0 ? "None" : formatDurationMinutes(data.downMinutes)}
              hint="Finished days only"
            />
            <StatCard icon={Globe} label="Outages" value={data.outages} />
            <StatCard
              icon={TriangleAlert}
              label="Without an SR"
              value={data.withoutSr}
              hint="Nor marked as not needed"
            />
          </div>
          <ChartFrame
            title="Uptime by day"
            window={span.label}
            columns={["Day", "Uptime %"]}
            rows={daily.map((p) => ({
              label: formatDate(p.label),
              values: [{ name: "Uptime %", value: p.value }],
            }))}
          >
            <SingleTrendChart data={daily} name="Uptime" labelOf={formatDate} unit="%" max={100} />
          </ChartFrame>
          <div className="grid gap-4 lg:grid-cols-2">
            {ranked("Longest down, by link", "Link", "Hours", hours(data.downByLink))}
            {ranked("Longest down, by provider", "Provider", "Hours", hours(data.downByProvider))}
            {ranked("Why they went down", "Cause", "Outages", data.byCause)}
            <ChartFrame
              title="When they went down"
              description="By hour of the day."
              window={span.label}
              columns={["Hour", "Outages"]}
              rows={table(
                data.byHour.map((p) => ({ ...p, label: hourOf(p.label) })),
                "Outages",
              )}
            >
              <SingleTrendChart data={data.byHour} name="Outages" labelOf={hourOf} />
            </ChartFrame>
          </div>
        </>
      ) : null}
    </div>
  );
}
