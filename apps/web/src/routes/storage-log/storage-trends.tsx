// Author: Brijesh Dave <https://github.com/brijeshdave>
// How full each volume is, how fast it is filling, and which runs out first.
import { type StorageUsage, formatDate, formatStorage } from "@reportly/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock, HardDrive, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { ChartFrame } from "@/components/charts/chart-frame.js";
import { RankedBarChart, SingleTrendChart } from "@/components/charts/charts.js";
import { SpanFilter, useSpan } from "@/components/span-filter.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Select } from "@/components/ui/form.js";
import { Card, EmptyState, StatCard } from "@/components/ui/primitives.js";
import { LevelBadge } from "@/routes/storage-log/level-badge.js";
import { fetchStorageSummary } from "@/services/storage-log.js";

const nameOf = (v: StorageUsage) => `${v.deviceName} ${v.name}`;
const round = (value: number) => Math.round(value * 10) / 10;

function outlook(v: StorageUsage): string {
  if (v.daysLeft !== null) {
    if (v.daysLeft === 0) return "Full";
    return v.daysLeft > 1095 ? "Over 3 years" : `${v.daysLeft} days`;
  }
  return v.perDayGb === null ? "Needs a week of readings" : "Not filling up";
}

export function StorageTrends() {
  const span = useSpan();
  const { from, to, locationId } = span;
  const [chosen, setChosen] = useState("");
  const summary = useQuery({
    queryKey: ["storage-log", "summary", from, to, locationId],
    queryFn: () => fetchStorageSummary({ from, to, locationId: locationId || undefined }),
    enabled: span.usable,
    placeholderData: keepPreviousData,
  });
  const data = summary.data;
  const volumes = data?.volumes ?? [];
  const shown = volumes.find((v) => v.id === chosen) ?? volumes[0];
  const high = volumes.filter((v) => v.level !== "ok").length;
  const soonest = volumes
    .filter((v) => v.daysLeft !== null)
    .sort((a, b) => a.daysLeft! - b.daysLeft!)[0];
  const fullest = volumes.slice(0, 15).map((v) => ({ label: nameOf(v), value: round(v.percent) }));
  const growing = volumes
    .filter((v) => (v.perDayGb ?? 0) > 0)
    .sort((a, b) => b.perDayGb! - a.perDayGb!)
    .slice(0, 15)
    .map((v) => ({ label: nameOf(v), value: round(v.perDayGb!) }));
  const line = (shown?.points ?? []).map((p) => ({ label: p.day, value: round(p.percent) }));
  const table = (rows: { label: string; value: number }[], name: string) =>
    rows.map((r) => ({ label: r.label, values: [{ name, value: r.value }] }));

  return (
    <div className="flex flex-col gap-4 pt-6">
      <SpanFilter span={span} busy={summary.isFetching} />
      {summary.error ? <ErrorAlert error={summary.error} /> : null}
      {data && volumes.length === 0 ? (
        <EmptyState
          icon={HardDrive}
          title="Nothing recorded in this span"
          description="The graphs fill in as the daily sheet does."
        />
      ) : null}
      {data && shown ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              icon={HardDrive}
              label="Used in all"
              value={formatStorage(data.usedGb)}
              hint={`of ${formatStorage(data.capacityGb)}`}
            />
            <StatCard icon={TriangleAlert} label="Past a limit" value={high} />
            <StatCard
              icon={CalendarClock}
              label="First to fill up"
              value={soonest ? outlook(soonest) : "—"}
              hint={soonest ? nameOf(soonest) : "None is filling up, or it is too soon to say"}
            />
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  {["Volume", "Used", "Full", "Growth per day", "Until full", "As of"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {volumes.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{nameOf(v)}</div>
                      <div className="text-xs text-muted-foreground">{v.locationName}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">
                      {formatStorage(v.usedGb)} of {formatStorage(v.capacityGb)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">
                      <LevelBadge percent={v.percent} level={v.level} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">
                      {v.perDayGb === null ? "—" : formatStorage(v.perDayGb)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">{outlook(v)}</td>
                    <td className="whitespace-nowrap px-4 py-2">{formatDate(v.day)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Select
            aria-label="Volume shown"
            className="max-w-sm"
            value={shown.id}
            onChange={(e) => setChosen(e.target.value)}
          >
            {volumes.map((v) => (
              <option key={v.id} value={v.id}>
                {nameOf(v)}
              </option>
            ))}
          </Select>
          <ChartFrame
            title={`How full ${nameOf(shown)} has been`}
            window={span.label}
            columns={["Day", "Full"]}
            rows={line.map((p) => ({
              label: formatDate(p.label),
              values: [{ name: "Full %", value: p.value }],
            }))}
          >
            <SingleTrendChart data={line} name="Full" labelOf={formatDate} unit="%" max={100} />
          </ChartFrame>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartFrame
              title="Fullest volumes"
              window={span.label}
              columns={["Volume", "Full %"]}
              rows={table(fullest, "Full %")}
            >
              <RankedBarChart data={fullest} unit="%" />
            </ChartFrame>
            <ChartFrame
              title="Filling fastest"
              description="GB a day, over the last 30 days of readings."
              window={span.label}
              columns={["Volume", "GB a day"]}
              rows={table(growing, "GB a day")}
            >
              <RankedBarChart data={growing} unit="GB a day" />
            </ChartFrame>
          </div>
        </>
      ) : null}
    </div>
  );
}
