// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the printers have printed: by day, by month, by machine and by place.
import { type ChartPoint, formatDate } from "@reportly/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileText, Printer, TriangleAlert } from "lucide-react";

import { ChartFrame } from "@/components/charts/chart-frame.js";
import { RankedBarChart, SingleTrendChart } from "@/components/charts/charts.js";
import { SpanFilter, useSpan } from "@/components/span-filter.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { StatCard } from "@/components/ui/primitives.js";
import { fetchPrintSummary } from "@/services/print-log.js";

const monthName = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export function PrintTrends() {
  const span = useSpan();
  const { from, to, locationId, label: window } = span;
  const summary = useQuery({
    queryKey: ["print-log", "summary", from, to, locationId],
    queryFn: () => fetchPrintSummary({ from, to, locationId: locationId || undefined }),
    enabled: span.usable,
    placeholderData: keepPreviousData,
  });
  const data = summary.data;
  const change =
    data && data.previousPages > 0
      ? Math.round(((data.pages - data.previousPages) / data.previousPages) * 100)
      : null;
  const table = (rows: ChartPoint[], labelOf = (label: string) => label) =>
    rows.map((r) => ({ label: labelOf(r.label), values: [{ name: "Pages", value: r.value }] }));

  return (
    <div className="flex flex-col gap-4 pt-6">
      <SpanFilter span={span} busy={summary.isFetching} />
      {summary.error ? <ErrorAlert error={summary.error} /> : null}

      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              icon={FileText}
              label="Pages printed"
              value={data.pages.toLocaleString()}
              hint={
                change === null
                  ? "Nothing before it to compare with"
                  : `${change >= 0 ? "+" : ""}${change}% on the same length before`
              }
            />
            <StatCard icon={Printer} label="Printers read" value={data.printers} />
            <StatCard
              icon={TriangleAlert}
              label="Missed readings"
              value={data.missed.toLocaleString()}
            />
          </div>
          <ChartFrame
            title="Pages by day"
            description="Counted on the day of the reading. After a missed day, the next reading carries both."
            window={window}
            columns={["Day", "Pages"]}
            rows={table(data.daily, formatDate)}
          >
            <SingleTrendChart data={data.daily} name="Pages" labelOf={formatDate} />
          </ChartFrame>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartFrame
              title="Busiest printers"
              window={window}
              columns={["Printer", "Pages"]}
              rows={table(data.byPrinter)}
            >
              <RankedBarChart data={data.byPrinter} unit="pages" />
            </ChartFrame>
            <ChartFrame
              title="Pages by month"
              window="The last 12 months"
              columns={["Month", "Pages"]}
              rows={table(data.monthly, monthName)}
            >
              <SingleTrendChart data={data.monthly} name="Pages" labelOf={monthName} />
            </ChartFrame>
            <ChartFrame
              title="Pages by site"
              window={window}
              columns={["Site", "Pages"]}
              rows={table(data.bySite)}
            >
              <RankedBarChart data={data.bySite} unit="pages" />
            </ChartFrame>
            <ChartFrame
              title="Pages by department"
              window={window}
              columns={["Department", "Pages"]}
              rows={table(data.byDepartment)}
            >
              <RankedBarChart data={data.byDepartment} unit="pages" />
            </ChartFrame>
          </div>
        </>
      ) : null}
    </div>
  );
}
