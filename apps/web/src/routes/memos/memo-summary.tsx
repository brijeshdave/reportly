// Author: Brijesh Dave <https://github.com/brijeshdave>
// The record over a span: who, about what, and which way it is going.
import { type MemoSummary as Summary, formatDate } from "@reportly/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Input, Spinner } from "@/components/ui/form.js";
import { Card } from "@/components/ui/primitives.js";
import { useSpan } from "@/components/span-filter.js";
import { fetchMemoSummary } from "@/services/memos.js";

const today = () => new Date().toLocaleDateString("en-CA");
const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

const COUNTS = ["Notes", "Reminders", "Warnings", "Final warnings"];
const counts = (
  r: Summary["types"][number] | Summary["months"][number] | Summary["people"][number],
) => [r.notes, r.reminders, r.warnings, r.finals] as ReactNode[];

export function MemoSummary() {
  const span = useSpan();
  const { from, to } = span;
  const summary = useQuery({
    queryKey: ["memos", "summary", from, to],
    queryFn: () => fetchMemoSummary({ from, to }),
    enabled: span.usable,
    placeholderData: keepPreviousData,
  });
  const data = summary.data;
  return (
    <div className="flex flex-col gap-6 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="From"
          className="w-44"
          value={from}
          max={to}
          onChange={(e) => e.target.value && span.setFrom(e.target.value)}
        />
        <span className="text-sm text-muted-foreground">to</span>
        <Input
          type="date"
          aria-label="To"
          className="w-44"
          value={to}
          max={today()}
          onChange={(e) => e.target.value && span.setTo(e.target.value)}
        />
        {summary.isFetching ? <Spinner /> : null}
      </div>
      {span.usable ? null : <Alert tone="warning">Choose a span of a year or less.</Alert>}
      {summary.error ? <ErrorAlert error={summary.error} /> : null}
      {data && data.people.length === 0 ? (
        <Card className="p-5 text-sm text-muted-foreground">
          Nothing noted or issued from {formatDate(from)} to {formatDate(to)}.
        </Card>
      ) : null}
      {data && data.people.length > 0 ? (
        <>
          <Table
            title="By person"
            heads={["Person", ...COUNTS, "Replied", "Improved", "Not improved"]}
            rows={data.people.map((p) => ({
              key: p.id,
              cells: [
                p.id.startsWith("gone:") ? (
                  p.name
                ) : (
                  <Link
                    to="/memos/people/$userId"
                    params={{ userId: p.id }}
                    className="font-medium hover:underline"
                  >
                    {p.name}
                  </Link>
                ),
                ...counts(p),
                p.replied,
                p.improved,
                p.notImproved,
              ],
            }))}
          />
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Table
              title="By subject"
              heads={["About", ...COUNTS]}
              rows={data.types.map((t) => ({ key: t.type, cells: [t.type, ...counts(t)] }))}
            />
            <Table
              title="By month"
              heads={["Month", ...COUNTS]}
              rows={data.months.map((m) => ({
                key: m.month,
                cells: [monthName(m.month), ...counts(m)],
              }))}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Counts what you may read. Drafts and withdrawn memos are left out.
          </p>
        </>
      ) : null}
    </div>
  );
}

function Table({
  title,
  heads,
  rows,
}: {
  title: string;
  heads: string[];
  rows: { key: string; cells: ReactNode[] }[];
}) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm" aria-label={title}>
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {heads.map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.key}>
                {row.cells.map((cell, i) => (
                  <td
                    key={heads[i]}
                    className={cell === 0 ? "px-4 py-2 text-muted-foreground" : "px-4 py-2"}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
