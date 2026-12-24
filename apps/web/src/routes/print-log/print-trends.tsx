// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the printers have printed: by day, by month, by machine and by place.
import { type ChartPoint, addDays, daysApart, formatDate } from "@reportly/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileText, Printer, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { ChartFrame } from "@/components/charts/chart-frame.js";
import { RankedBarChart, SingleTrendChart } from "@/components/charts/charts.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Input, Select, Spinner } from "@/components/ui/form.js";
import { StatCard } from "@/components/ui/primitives.js";
import { fetchLocations } from "@/services/locations.js";
import { fetchPrintSummary } from "@/services/print-log.js";

const today = () => new Date().toLocaleDateString("en-CA");
const monthName = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

export function PrintTrends() {
  const [to, setTo] = useState(today);
  const [from, setFrom] = useState(() => addDays(today(), -29));
  const [locationId, setLocationId] = useState("");
  const locations = useQuery({ queryKey: ["locations"], queryFn: fetchLocations });
  const usable = from <= to && daysApart(from, to) <= 366;
  const summary = useQuery({
    queryKey: ["print-log", "summary", from, to, locationId],
    queryFn: () => fetchPrintSummary({ from, to, locationId: locationId || undefined }),
    enabled: usable,
    placeholderData: keepPreviousData,
  });
  const data = summary.data;
  const window = `${formatDate(from)} to ${formatDate(to)}`;
  const change =
    data && data.previousPages > 0
      ? Math.round(((data.pages - data.previousPages) / data.previousPages) * 100)
      : null;
  const table = (rows: ChartPoint[], labelOf = (label: string) => label) =>
    rows.map((r) => ({ label: labelOf(r.label), values: [{ name: "Pages", value: r.value }] }));

  return (
    <div className="flex flex-col gap-4 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="From"
          className="w-44"
          value={from}
          max={to}
          onChange={(e) => e.target.value && setFrom(e.target.value)}
        />
        <span className="text-sm text-muted-foreground">to</span>
        <Input
          type="date"
          aria-label="To"
          className="w-44"
          value={to}
          max={today()}
          onChange={(e) => e.target.value && setTo(e.target.value)}
        />
        <Select
          aria-label="Site"
          className="w-48"
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
        >
          <option value="">Every site</option>
          {(locations.data ?? []).map((site) => (
            <option key={site.id} value={site.id}>
              {site.name}
            </option>
          ))}
        </Select>
        {summary.isFetching ? <Spinner /> : null}
      </div>
      {!usable ? <Alert tone="warning">Choose a span of a year or less.</Alert> : null}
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
