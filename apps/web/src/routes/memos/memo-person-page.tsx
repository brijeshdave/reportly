// Author: Brijesh Dave <https://github.com/brijeshdave>
// One person's record: what was noted, the memos that followed, and how each went.
import {
  MEMO_LEVEL_LABELS,
  MEMO_OUTCOME_LABELS,
  type Memo,
  type MemoNote,
  formatDate,
} from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { NotebookPen, Plus } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { LevelBadge, StatusBadge } from "@/routes/memos/memo-badges.js";
import { NoteForm } from "@/routes/memos/note-form.js";
import { refreshMemos } from "@/routes/memos/refresh.js";
import { deleteMemoNote, fetchMemoRecord } from "@/services/memos.js";

const dayOf = (at: string) => new Date(at).toLocaleDateString("en-CA");
type Item = { at: string } & ({ note: MemoNote } | { memo: Memo });

export function MemoPersonPage({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const record = useQuery({
    queryKey: ["memos", "record", userId],
    queryFn: () => fetchMemoRecord(userId),
  });
  const back = (
    <Link
      to="/memos"
      search={{ tab: "people" }}
      className="text-sm font-medium text-primary hover:underline"
    >
      ← All people
    </Link>
  );
  if (record.error) {
    return (
      <div className="space-y-4">
        <ErrorAlert error={record.error} />
        {back}
      </div>
    );
  }
  if (!record.data) return <Spinner />;
  const { figures, notes, memos } = record.data;
  const items: Item[] = [
    // First, so that on one day a memo stands above the notes it came from.
    ...memos.map((memo) => ({ at: dayOf(memo.issuedAt ?? memo.createdAt), memo })),
    ...notes.map((note) => ({ at: note.day, note })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <PageHeader
        title={figures.name}
        description={figures.designation ?? undefined}
        actions={
          <>
            <Button variant="secondary" onClick={() => setAdding(true)} disabled={adding}>
              <NotebookPen className="h-4 w-4" aria-hidden />
              Add a note
            </Button>
            <Link
              to="/memos/$memoId"
              params={{ memoId: "new" }}
              search={{ to: userId }}
              className="brand-gradient inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-medium text-primary-foreground"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Write a memo
            </Link>
          </>
        }
      />
      {back}
      <div className="mt-4 flex max-w-4xl flex-col gap-4">
        <Card className="p-5">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {[
              ["Open notes", figures.notes],
              ["Overdue tasks", figures.overdueTasks],
              ["Finished late", figures.lateTasks],
              ["Missed routines", figures.missedRoutines],
              ["Memos, 6 months", figures.memos],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-2xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-muted-foreground">
            If you write a memo now, the usual level is{" "}
            {MEMO_LEVEL_LABELS[figures.suggestedLevel].toLowerCase()}. You decide.
          </p>
        </Card>
        {adding ? <NoteForm personId={userId} onDone={() => setAdding(false)} /> : null}
        {items.length === 0 ? (
          <Card className="p-5 text-sm text-muted-foreground">Nothing noted and no memos.</Card>
        ) : null}
        {items.map((item) =>
          "memo" in item ? (
            <Card key={item.memo.id} className="p-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {formatDate(item.memo.issuedAt ?? item.memo.createdAt)}
                <LevelBadge level={item.memo.level} />
                <StatusBadge status={item.memo.status} />
                {item.memo.outcome ? (
                  <Badge tone={item.memo.outcome === "improved" ? "success" : "danger"}>
                    {MEMO_OUTCOME_LABELS[item.memo.outcome]}
                  </Badge>
                ) : null}
              </div>
              <Link
                to="/memos/$memoId"
                params={{ memoId: item.memo.id }}
                className="mt-1 block font-medium hover:underline"
              >
                {item.memo.subject}
              </Link>
              <p className="text-xs text-muted-foreground">
                {item.memo.type} · from {item.memo.issuerName}
                {item.memo.repliedAt ? " · replied" : ""}
              </p>
            </Card>
          ) : editing === item.note.id ? (
            <NoteForm key={item.note.id} note={item.note} onDone={() => setEditing(null)} />
          ) : (
            <Card key={item.note.id} className="border-dashed p-5">
              <p className="text-xs text-muted-foreground">
                {formatDate(item.note.day)} · Note · {item.note.type} · by {item.note.authorName}
                {item.note.memoId ? " · used in a memo" : ""}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.note.text}</p>
              {item.note.mayEdit ? (
                <div className="mt-2 flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(item.note.id)}>
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeleting(item.note.id)}>
                    Delete
                  </Button>
                </div>
              ) : null}
            </Card>
          ),
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this note?"
        description="It cannot be brought back."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteMemoNote(deleting!);
          await refreshMemos(queryClient);
        }}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
