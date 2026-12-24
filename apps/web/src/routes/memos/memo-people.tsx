// Author: Brijesh Dave <https://github.com/brijeshdave>
// Your people, those who may need a word first.
import { MEMO_FIGURE_DAYS } from "@reportly/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { NotebookPen, Users } from "lucide-react";
import { useState } from "react";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Input, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { LevelBadge } from "@/routes/memos/memo-badges.js";
import { NoteForm } from "@/routes/memos/note-form.js";
import { fetchMemoFigures } from "@/services/memos.js";

export function MemoPeople() {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const figures = useQuery({ queryKey: ["memos", "figures"], queryFn: fetchMemoFigures });
  const all = figures.data ?? [];
  const term = query.trim().toLowerCase();
  const shown = all.filter((p) => `${p.name} ${p.designation ?? ""}`.toLowerCase().includes(term));
  if (figures.isSuccess && all.length === 0) {
    return (
      <div className="pt-6">
        <EmptyState
          icon={Users}
          title="Nobody reports to you here"
          description="Reporting lines are set on Departments."
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          type="search"
          aria-label="Search people"
          placeholder="Search by name or designation"
          className="max-w-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button variant="secondary" onClick={() => setAdding(true)} disabled={adding}>
          <NotebookPen className="h-4 w-4" aria-hidden />
          Add a note
        </Button>
      </div>
      {adding ? <NoteForm onDone={() => setAdding(false)} /> : null}
      {figures.error ? <ErrorAlert error={figures.error} /> : null}
      {figures.isLoading ? <Spinner /> : null}
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {[
                "Person",
                "Notes",
                "Overdue tasks",
                "Finished late",
                "Missed routines",
                "Memos, 6 months",
              ].map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2">
                  <Link
                    to="/memos/people/$userId"
                    params={{ userId: p.id }}
                    className="font-medium hover:underline"
                  >
                    {p.name}
                  </Link>
                  {p.attention ? (
                    <span className="ml-2">
                      <Badge tone="warning">Needs attention</Badge>
                    </span>
                  ) : null}
                  {p.designation ? (
                    <div className="text-xs text-muted-foreground">{p.designation}</div>
                  ) : null}
                </td>
                {[p.notes, p.overdueTasks, p.lateTasks, p.missedRoutines].map((n, i) => (
                  <td
                    key={i}
                    className={
                      n === 0 ? "px-4 py-2 text-muted-foreground" : "px-4 py-2 font-medium"
                    }
                  >
                    {n}
                  </td>
                ))}
                <td className="whitespace-nowrap px-4 py-2">
                  {p.lastLevel ? (
                    <span className="flex items-center gap-2">
                      {p.memos}
                      <LevelBadge level={p.lastLevel} />
                    </span>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {figures.isSuccess && shown.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nobody matches.</p>
        ) : null}
      </Card>
      <p className="text-xs text-muted-foreground">
        Notes, late tasks and missed routines are from the last {MEMO_FIGURE_DAYS} days. A figure is
        a reason to ask, not a finding.
      </p>
    </div>
  );
}
