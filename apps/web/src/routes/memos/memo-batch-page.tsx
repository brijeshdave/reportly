// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos written together: read each through, then issue them all.
import { type IssuedBatch, formatDate } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Send } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Spinner } from "@/components/ui/form.js";
import { Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { EvidenceView } from "@/routes/memos/evidence-view.js";
import { LevelBadge, StatusBadge } from "@/routes/memos/memo-badges.js";
import { NoteList } from "@/routes/memos/note-list.js";
import { refreshMemos } from "@/routes/memos/refresh.js";
import { fetchMemoBatch, issueMemoBatch } from "@/services/memos.js";

export function MemoBatchPage({ batchId }: { batchId: string }) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<IssuedBatch | null>(null);
  const batch = useQuery({
    queryKey: ["memos", "batch", batchId],
    queryFn: () => fetchMemoBatch(batchId),
  });
  const memos = batch.data ?? [];
  const drafts = memos.filter((m) => m.status === "draft").length;
  return (
    <>
      <PageHeader
        title="Memos written together"
        description="A separate memo for each person. Nobody is told that others got one."
        actions={
          drafts > 0 ? (
            <Button onClick={() => setAsking(true)}>
              <Send className="h-4 w-4" aria-hidden />
              {drafts === 1 ? "Issue 1 memo" : `Issue all ${drafts}`}
            </Button>
          ) : undefined
        }
      />
      <Link
        to="/memos"
        search={{ tab: "given" }}
        className="text-sm font-medium text-primary hover:underline"
      >
        ← All memos
      </Link>
      <div className="mt-4 flex max-w-3xl flex-col gap-3">
        {batch.error ? <ErrorAlert error={batch.error} /> : null}
        {batch.isLoading ? <Spinner /> : null}
        {result && result.issued > 0 ? (
          <Alert tone="success">
            {result.issued === 1 ? "1 memo issued." : `${result.issued} memos issued.`}
          </Alert>
        ) : null}
        {result && result.failed.length > 0 ? (
          <Alert tone="error">
            {result.failed.map((f) => (
              <p key={f.name}>
                {f.name}: {f.message}
              </p>
            ))}
          </Alert>
        ) : null}
        {memos.map((memo) => (
          <Card key={memo.id} className="p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto font-semibold">{memo.recipientName}</h2>
              <LevelBadge level={memo.level} />
              <StatusBadge status={memo.status} />
              <Link
                to="/memos/$memoId"
                params={{ memoId: memo.id }}
                className="text-sm font-medium text-primary hover:underline"
                aria-label={`Open the memo to ${memo.recipientName}`}
              >
                {memo.may.edit ? "Open or edit" : "Open"}
              </Link>
            </div>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer">{memo.subject}</summary>
              <div className="mt-3 space-y-4 border-t border-border pt-3">
                <p className="whitespace-pre-wrap break-words">{memo.body}</p>
                {memo.replyBy ? (
                  <p className="text-muted-foreground">Reply by {formatDate(memo.replyBy)}</p>
                ) : null}
                {memo.notes.length > 0 ? <NoteList notes={memo.notes} /> : null}
                {memo.evidence ? <EvidenceView evidence={memo.evidence} /> : null}
              </div>
            </details>
          </Card>
        ))}
      </div>
      <ConfirmDialog
        open={asking}
        title={drafts === 1 ? "Issue this memo?" : `Issue ${drafts} memos?`}
        description="Each person is told at once. They cannot be changed afterwards, only withdrawn."
        confirmLabel="Issue"
        onConfirm={async () => {
          setResult(await issueMemoBatch(batchId));
          await queryClient.invalidateQueries({ queryKey: ["memos", "one"] });
          await refreshMemos(queryClient);
        }}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
