// Author: Brijesh Dave <https://github.com/brijeshdave>
// One memo as a letter, with what the reader may do about it. Prints on one sheet.
import {
  MEMO_LEVEL_LABELS,
  MEMO_OUTCOMES,
  MEMO_OUTCOME_LABELS,
  type MemoDetail,
  type MemoOutcome,
  formatDate,
  formatDateTime,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Pencil, Printer, Send } from "lucide-react";
import { type ReactNode, useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { EvidenceView } from "@/routes/memos/evidence-view.js";
import { LevelBadge, StatusBadge } from "@/routes/memos/memo-badges.js";
import { refreshMemos } from "@/routes/memos/refresh.js";
import { NoteList } from "@/routes/memos/note-list.js";
import { MemoEditor } from "@/routes/memos/memo-editor.js";
import {
  acknowledgeMemo,
  closeMemo,
  discardMemo,
  fetchMemo,
  issueMemo,
  replyToMemo,
  withdrawMemo,
} from "@/services/memos.js";

const Back = () => (
  <Link to="/memos" className="text-sm font-medium text-primary hover:underline">
    ← All memos
  </Link>
);

export function MemoPage({
  memoId,
  to,
  follows,
}: {
  memoId: string;
  /** Who a new one starts out addressed to, and the memo it comes after. */
  to?: string;
  follows?: string;
}) {
  const isNew = memoId === "new";
  const [editing, setEditing] = useState(false);
  const memo = useQuery({
    queryKey: ["memos", "one", memoId],
    queryFn: () => fetchMemo(memoId),
    enabled: !isNew,
  });
  if (isNew) {
    return (
      <>
        <PageHeader title={follows ? "Write the next memo" : "Write a memo"} />
        <Back />
        <div className="mt-4">
          <MemoEditor to={to} follows={follows} />
        </div>
      </>
    );
  }
  if (memo.error) {
    return (
      <div className="space-y-4">
        <ErrorAlert error={memo.error} />
        <Back />
      </div>
    );
  }
  if (!memo.data) return <Spinner />;
  const data = memo.data;
  return (
    <>
      <PageHeader
        title={data.number ? `Memo no. ${data.number}` : "Draft memo"}
        actions={
          <div className="no-print flex items-center gap-2">
            <StatusBadge status={data.status} />
            {data.status === "draft" ? null : (
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer className="h-4 w-4" aria-hidden />
                Print
              </Button>
            )}
          </div>
        }
      />
      <div className="no-print flex flex-wrap gap-4">
        <Back />
        {data.batchId ? (
          <Link
            to="/memos/batches/$batchId"
            params={{ batchId: data.batchId }}
            className="text-sm font-medium text-primary hover:underline"
          >
            Written together with others
          </Link>
        ) : null}
      </div>
      <div className="mt-4">
        {editing && data.may.edit ? (
          <MemoEditor memo={data} onSaved={() => setEditing(false)} />
        ) : (
          <div className="flex max-w-3xl flex-col gap-4">
            <Letter memo={data} />
            <Actions memo={data} onEdit={() => setEditing(true)} />
          </div>
        )}
      </div>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 18mm; }
          body * { visibility: hidden !important; }
          .memo-print, .memo-print * { visibility: visible !important; }
          .memo-print { position: absolute; inset: 0; width: 100%; border: none !important; box-shadow: none !important; padding: 0 !important; }
        }
      `}</style>
    </>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex gap-3">
    <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);
const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t border-border pt-4">
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    {children}
  </section>
);
const Words = ({ children }: { children: string }) => (
  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{children}</p>
);
const titled = (name: string, designation: string | null) =>
  designation ? `${name}, ${designation}` : name;

function Letter({ memo }: { memo: MemoDetail }) {
  return (
    <Card className="memo-print space-y-5 p-8">
      {memo.status === "withdrawn" ? (
        <Alert tone="info">
          Withdrawn on {formatDate(memo.withdrawnAt)}: {memo.withdrawnReason}
        </Alert>
      ) : null}
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">
            {memo.companyName}
            {memo.number ? ` · Memo no. ${memo.number}` : ""}
          </p>
          <h2 className="text-xl font-semibold">{memo.subject}</h2>
        </div>
        <span className="print:hidden">
          <LevelBadge level={memo.level} />
        </span>
      </div>
      <dl className="space-y-1 text-sm">
        <Row label="To">{titled(memo.recipientName, memo.recipientDesignation)}</Row>
        <Row label="From">{titled(memo.issuerName, memo.issuerDesignation)}</Row>
        <Row label="Date">{memo.issuedAt ? formatDate(memo.issuedAt) : "Not issued"}</Row>
        <Row label="About">
          {memo.type} · {MEMO_LEVEL_LABELS[memo.level]}
        </Row>
        {memo.follows ? (
          <Row label="After">
            <Link
              to="/memos/$memoId"
              params={{ memoId: memo.follows.id }}
              className="text-primary hover:underline"
            >
              Memo no. {memo.follows.number}
            </Link>
          </Row>
        ) : null}
        {memo.replyBy ? <Row label="Reply by">{formatDate(memo.replyBy)}</Row> : null}
        {memo.followUpOn ? <Row label="Review on">{formatDate(memo.followUpOn)}</Row> : null}
      </dl>
      <Words>{memo.body}</Words>
      {memo.notes.length > 0 ? (
        <Part title="What was noted">
          <NoteList notes={memo.notes} />
        </Part>
      ) : null}
      {memo.evidence ? (
        <Part
          title={`From the record, ${formatDate(memo.evidence.from)} to ${formatDate(memo.evidence.to)}`}
        >
          <EvidenceView evidence={memo.evidence} />
        </Part>
      ) : null}
      {memo.acknowledgedAt ? (
        <Part title={memo.reply ? `Reply from ${memo.recipientName}` : "Acknowledged"}>
          {memo.reply ? <Words>{memo.reply}</Words> : null}
          <p className="mt-2 text-xs text-muted-foreground">
            Read and acknowledged on {formatDateTime(memo.acknowledgedAt)}
          </p>
        </Part>
      ) : null}
      {memo.closedAt ? (
        <Part title={`Closed on ${formatDate(memo.closedAt)}`}>
          {memo.outcome ? (
            <p className="text-sm font-medium">{MEMO_OUTCOME_LABELS[memo.outcome]}</p>
          ) : null}
          {memo.closedNote ? <Words>{memo.closedNote}</Words> : null}
        </Part>
      ) : null}
    </Card>
  );
}

function Actions({ memo, onEdit }: { memo: MemoDetail; onEdit: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [asking, setAsking] = useState<"issue" | "discard" | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [outcome, setOutcome] = useState<MemoOutcome | "">("");
  const words = text.trim() || null;
  const act = useMutation({
    mutationFn: (run: () => Promise<MemoDetail>) => run(),
    onSuccess: async (saved) => {
      setText("");
      setWithdrawing(false);
      queryClient.setQueryData(["memos", "one", memo.id], saved);
      await refreshMemos(queryClient);
    },
  });
  const { may } = memo;
  const box = (label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      {(aria) => (
        <Textarea {...aria} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      )}
    </Field>
  );
  const button = (label: string, run: () => Promise<MemoDetail>, disabled = false) => (
    <Button disabled={disabled || act.isPending} onClick={() => act.mutate(run)}>
      {act.isPending ? <Spinner /> : null}
      {label}
    </Button>
  );

  return (
    <div className="no-print space-y-4">
      {act.error ? <ErrorAlert error={act.error} /> : null}
      {may.edit ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAsking("issue")}>
            <Send className="h-4 w-4" aria-hidden />
            Issue memo
          </Button>
          <Button variant="secondary" onClick={onEdit}>
            <Pencil className="h-4 w-4" aria-hidden />
            Edit
          </Button>
          <Button variant="ghost" onClick={() => setAsking("discard")}>
            Discard draft
          </Button>
        </div>
      ) : null}
      {may.acknowledge ? (
        <Card className="space-y-4 p-6">
          <h2 className="text-sm font-semibold">Your answer</h2>
          {box("Reply", "You can leave this empty now and reply later. A reply is sent once.")}
          {button(words ? "Acknowledge and reply" : "I have read this", () =>
            acknowledgeMemo(memo.id, words),
          )}
          <p className="text-xs text-muted-foreground">
            Acknowledging says you have read it, not that you agree.
          </p>
        </Card>
      ) : null}
      {may.reply ? (
        <Card className="space-y-4 p-6">
          {box("Reply", "Sent once, and cannot be changed afterwards.")}
          {button("Send reply", () => replyToMemo(memo.id, words!), !words)}
        </Card>
      ) : null}
      {withdrawing ? (
        <Card className="space-y-4 p-6">
          {box("Why is it withdrawn?", `${memo.recipientName} will see this.`)}
          <div className="flex gap-2">
            {button("Withdraw memo", () => withdrawMemo(memo.id, words!), !words)}
            <Button variant="secondary" onClick={() => setWithdrawing(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : may.close ? (
        <Card className="space-y-4 p-6">
          <Field label="How did it go?">
            {(aria) => (
              <Select
                {...aria}
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as MemoOutcome | "")}
              >
                <option value="">Not said</option>
                {MEMO_OUTCOMES.map((value) => (
                  <option key={value} value={value}>
                    {MEMO_OUTCOME_LABELS[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {box("Closing note", `Optional. ${memo.recipientName} can read both.`)}
          {button("Close memo", () =>
            closeMemo(memo.id, { note: words, outcome: outcome || null }),
          )}
        </Card>
      ) : null}
      {may.followUp && memo.recipientId ? (
        <Link
          to="/memos/$memoId"
          params={{ memoId: "new" }}
          search={{ to: memo.recipientId, follows: memo.id }}
          className="mr-4 text-sm font-medium text-primary hover:underline"
        >
          Write the next memo
        </Link>
      ) : null}
      {may.withdraw && !withdrawing ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setText("");
            setWithdrawing(true);
          }}
        >
          Withdraw this memo
        </Button>
      ) : null}
      <ConfirmDialog
        open={asking !== null}
        title={asking === "discard" ? "Discard this draft?" : `Issue to ${memo.recipientName}?`}
        description={
          asking === "discard"
            ? "Nobody else has seen it. It cannot be brought back."
            : "They are told at once. It cannot be changed afterwards, only withdrawn."
        }
        confirmLabel={asking === "discard" ? "Discard" : "Issue memo"}
        onConfirm={async () => {
          if (asking === "discard") {
            await discardMemo(memo.id);
            await refreshMemos(queryClient);
            await navigate({ to: "/memos", search: { tab: "given" } });
          } else {
            await act.mutateAsync(() => issueMemo(memo.id));
          }
        }}
        onClose={() => setAsking(null)}
      />
    </div>
  );
}
