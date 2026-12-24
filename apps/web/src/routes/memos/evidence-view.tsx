// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the record says about somebody over a span, as a memo shows it.
import { type MemoEvidence, type MemoEvidenceKind, formatDate } from "@reportly/shared";
import type { ReactNode } from "react";

export const EVIDENCE_LABELS: Record<MemoEvidenceKind, string> = {
  tasks: "Overdue tasks",
  late: "Tasks finished late",
  routines: "Missed routines",
  activity: "Activity",
};

const dayOr = (day: string | null) => (day ? formatDate(day) : "Never");

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium">{title}</h4>
      {children}
    </div>
  );
}

function Dated({ rows, none }: { rows: { title: string; day: string }[]; none: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{none}</p>;
  return (
    <ul className="space-y-0.5 text-sm">
      {rows.map((row, i) => (
        <li key={`${row.title}-${row.day}-${i}`} className="flex justify-between gap-4">
          <span className="min-w-0 break-words">{row.title}</span>
          <span className="shrink-0 text-muted-foreground">{formatDate(row.day)}</span>
        </li>
      ))}
    </ul>
  );
}

export function EvidenceView({ evidence }: { evidence: MemoEvidence }) {
  const { tasks, late, routines, activity } = evidence;
  return (
    <div className="space-y-4">
      {tasks ? (
        <Block title={`Overdue tasks (${tasks.length})`}>
          <Dated
            rows={tasks.map((t) => ({ title: t.title, day: t.dueOn }))}
            none="None fell due and stayed open."
          />
        </Block>
      ) : null}
      {late ? (
        <Block title={`Tasks finished late (${late.length})`}>
          <Dated
            rows={late.map((t) => ({
              title: `${t.title} (due ${formatDate(t.dueOn)})`,
              day: t.doneOn,
            }))}
            none="None finished after the day they were due."
          />
        </Block>
      ) : null}
      {routines ? (
        <Block title={`Missed routines (${routines.length})`}>
          <Dated rows={routines} none="None missed." />
        </Block>
      ) : null}
      {activity ? (
        <Block title="Activity">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            {[
              ["Entries filed", String(activity.entriesFiled)],
              ["Last entry", dayOr(activity.lastEntry)],
              ["Last task done", dayOr(activity.lastTask)],
              ["Last routine done", dayOr(activity.lastRoutine)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </Block>
      ) : null}
    </div>
  );
}
