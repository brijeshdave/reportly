// Author: Brijesh Dave <https://github.com/brijeshdave>
// Writing a memo to one person or several, with what is on record about them beside it.
import {
  MEMO_EVIDENCE_KINDS,
  MEMO_LEVELS,
  MEMO_LEVEL_LABELS,
  type MemoDetail,
  type MemoEvidenceKind,
  type MemoFigures,
  type MemoSettings,
  type MemoTemplate,
  type MemosInput,
  addDays,
  formatDate,
  placeholdersIn,
  saveMemosSchema,
} from "@reportly/shared";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { MultiSelect } from "@/components/multi-select.js";
import { SearchableSelect } from "@/components/searchable-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { EVIDENCE_LABELS, EvidenceView } from "@/routes/memos/evidence-view.js";
import { refreshMemos } from "@/routes/memos/refresh.js";
import {
  createMemo,
  createMemos,
  fetchMemo,
  fetchMemoEvidence,
  fetchMemoFigures,
  fetchMemoPeople,
  fetchMemoSettings,
  fetchMemoTemplates,
  fetchOpenNotes,
  updateMemo,
} from "@/services/memos.js";

const today = () => new Date().toLocaleDateString("en-CA");

interface Values {
  recipientIds: string[];
  type: string;
  level: string;
  subject: string;
  body: string;
  from: string;
  to: string;
  kinds: MemoEvidenceKind[];
  replyBy: string;
  followUpOn: string;
  noteIds: string[];
}
interface Start {
  memo?: MemoDetail;
  /** Who a new one starts out addressed to. */
  to?: string;
  /** The memo a new one comes after. */
  follows?: string;
  onSaved?: () => void;
}

/** The days a new memo offers come from the settings, so those are waited for. */
export function MemoEditor(start: Start) {
  const settings = useQuery({ queryKey: ["memos", "settings"], queryFn: fetchMemoSettings });
  const before = useQuery({
    queryKey: ["memos", "one", start.follows],
    queryFn: () => fetchMemo(start.follows!),
    enabled: start.follows !== undefined,
  });
  const error = settings.error ?? before.error;
  if (error) return <ErrorAlert error={error} />;
  if (!settings.data || (start.follows && !before.data)) return <Spinner />;
  return <Editor {...start} settings={settings.data} before={before.data} />;
}

function Editor({
  memo,
  to: startTo,
  before,
  settings,
  onSaved,
}: Start & { settings: MemoSettings; before?: MemoDetail }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const people = useQuery({ queryKey: ["memos", "people"], queryFn: fetchMemoPeople });
  const figures = useQuery({ queryKey: ["memos", "figures"], queryFn: fetchMemoFigures });
  const notes = useQuery({ queryKey: ["memos", "notes"], queryFn: fetchOpenNotes });
  const templates = useQuery({ queryKey: ["memos", "templates"], queryFn: fetchMemoTemplates });
  const [replacing, setReplacing] = useState<MemoTemplate | null>(null);
  const [used, setUsed] = useState<MemoTemplate | null>(null);
  const [looking, setLooking] = useState("");
  // One draft is one person's, as is a memo that comes after another.
  const single = memo !== undefined || before !== undefined;
  const followsId = memo?.follows?.id ?? before?.id ?? null;
  const form = useForm<Values, MemosInput>({
    schema: saveMemosSchema,
    initial: {
      recipientIds: [memo?.recipientId ?? before?.recipientId ?? startTo ?? ""].filter(Boolean),
      type: memo?.type ?? before?.type ?? "",
      level: memo?.level ?? "reminder",
      subject: memo?.subject ?? before?.subject ?? "",
      body: memo?.body ?? "",
      from: memo?.evidenceWanted?.from ?? addDays(today(), -29),
      to: memo?.evidenceWanted?.to ?? today(),
      kinds: memo?.evidenceWanted?.kinds ?? [],
      replyBy: memo ? (memo.replyBy ?? "") : addDays(today(), settings.replyWithinDays),
      followUpOn: memo ? (memo.followUpOn ?? "") : addDays(today(), settings.followUpAfterDays),
      noteIds: memo?.notes.map((n) => n.id) ?? [],
    },
    toPayload: ({ from, to, kinds, replyBy, followUpOn, ...v }) => ({
      ...v,
      replyBy: replyBy || null,
      followUpOn: followUpOn || null,
      evidence: kinds.length > 0 ? { from, to, kinds } : null,
    }),
    // Written to one person, the API calls the same box by its other name.
    fieldName: (key) => (key === "recipientId" ? "recipientIds" : key.split(".")[0]!),
    submit: ({ recipientIds, ...words }) => {
      const one = { ...words, recipientId: recipientIds[0]!, followsId };
      if (memo) return updateMemo(memo.id, one);
      return recipientIds.length === 1 ? createMemo(one) : createMemos({ recipientIds, ...words });
    },
    onSuccess: async (result) => {
      const saved = result as MemoDetail | { batchId: string; memos: number };
      await refreshMemos(queryClient);
      if (!("id" in saved)) {
        const params = { batchId: saved.batchId };
        await navigate({ to: "/memos/batches/$batchId", params, replace: true });
        return;
      }
      queryClient.setQueryData(["memos", "one", saved.id], saved);
      onSaved?.();
      if (!memo) {
        await navigate({ to: "/memos/$memoId", params: { memoId: saved.id }, replace: true });
      }
    },
  });
  const { recipientIds, from, to, kinds, noteIds } = form.values;
  const chosen = (people.data ?? []).filter((p) => recipientIds.includes(p.id));
  const recipientId = recipientIds.includes(looking) ? looking : (recipientIds[0] ?? "");
  const options = (people.data ?? []).map((p) => ({
    value: p.id,
    label: p.name,
    hint: p.designation ?? undefined,
  }));
  const address = (next: string[]) => {
    form.set("recipientIds", next);
    // A note about somebody no longer written to has no memo to go in.
    const theirs = (notes.data ?? []).filter((n) => next.includes(n.personId)).map((n) => n.id);
    form.set(
      "noteIds",
      noteIds.filter((id) => theirs.includes(id)),
    );
  };
  // Another draft's notes are spoken for.
  const usable = (notes.data ?? []).filter(
    (n) => recipientIds.includes(n.personId) && (n.memoId === null || n.memoId === memo?.id),
  );
  const apply = (template: MemoTemplate) => {
    setUsed(template);
    form.set("type", template.type);
    form.set("level", template.level);
    form.set("subject", template.subject);
    form.set("body", template.body);
    form.set("kinds", template.evidenceKinds);
  };
  const choose = (key: string) => {
    const template = offered.find((t) => templateKey(t) === key);
    if (!template) return;
    const { subject, body } = form.values;
    const untouched =
      (subject.trim() === "" || subject === before?.subject) && body.trim() === ""
        ? true
        : used !== null && subject === used.subject && body === used.body;
    if (untouched) apply(template);
    else setReplacing(template);
  };
  const offered = (templates.data ?? []).filter((t) => t.isActive);
  const blanks = placeholdersIn(`${form.values.subject}\n${form.values.body}`);
  const evidence = useQuery({
    queryKey: ["memos", "evidence", recipientId, from, to],
    queryFn: () => fetchMemoEvidence(recipientId, { from, to }),
    enabled: recipientId !== "" && from !== "" && to !== "" && from <= to,
    placeholderData: keepPreviousData,
  });
  const found = evidence.data;
  // A type since taken off the list still has to show on the draft that uses it.
  const types = [
    ...new Set(
      [...settings.types, ...offered.map((t) => t.type), form.values.type].filter(Boolean),
    ),
  ];

  return (
    <>
      <form {...form.formProps} className="grid items-start gap-4 xl:grid-cols-[3fr_2fr]">
        <Card className="space-y-4 p-6">
          {form.formError ? <ErrorAlert error={form.formError} /> : null}
          {people.error ? <ErrorAlert error={people.error} /> : null}
          <Field
            label="To"
            required
            error={form.errorFor("recipientIds")}
            hint={
              people.data?.length === 0
                ? "Nobody reports to you in this company. Reporting lines are set on Departments."
                : single
                  ? undefined
                  : "Choose several to write the same to each. Everybody gets a separate memo, and nobody is told about the others."
            }
          >
            {(aria) =>
              single ? (
                <SearchableSelect
                  {...aria}
                  ariaLabel="To"
                  name="recipientIds"
                  value={recipientId}
                  onChange={(next) => address(next ? [next] : [])}
                  options={options}
                  placeholder="Choose a person"
                  disabled={before !== undefined || followsId !== null}
                />
              ) : (
                <MultiSelect
                  {...aria}
                  name="recipientIds"
                  ariaLabel="To"
                  values={recipientIds}
                  onChange={address}
                  options={options}
                  placeholder="Choose one or more people"
                />
              )
            }
          </Field>
          {chosen.length > 1 ? (
            <p className="text-sm text-muted-foreground">{chosen.map((p) => p.name).join(", ")}</p>
          ) : null}
          {offered.length > 0 ? (
            <Field
              label="Start from a template"
              hint="Fills in the rest. Change anything you like."
            >
              {(aria) => (
                <Select
                  {...aria}
                  value={used ? templateKey(used) : ""}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">Choose</option>
                  {offered.map((t) => (
                    <option key={templateKey(t)} value={templateKey(t)}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="About" required error={form.errorFor("type")}>
              {(aria) => (
                <Select {...aria} {...form.register("type")}>
                  <option value="">Choose</option>
                  {types.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="Level"
              required
              hint={levelHint((figures.data ?? []).filter((f) => recipientIds.includes(f.id)))}
              error={form.errorFor("level")}
            >
              {(aria) => (
                <Select {...aria} {...form.register("level")}>
                  {MEMO_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {MEMO_LEVEL_LABELS[level]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="Subject" required error={form.errorFor("subject")}>
            {(aria) => <Input {...aria} {...form.register("subject")} />}
          </Field>
          <Field
            label="Memo"
            required
            hint={
              blanks.length > 0
                ? `${blanks.map((b) => `{${b}}`).join(", ")} ${blanks.length > 1 ? "are" : "is"} filled in for each person when you save.`
                : "Say what happened, what you expect, and by when."
            }
            error={form.errorFor("body")}
          >
            {(aria) => <Textarea {...aria} {...form.register("body")} rows={12} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Reply by"
              hint="They are reminded on the day, and you are told if no reply comes."
              error={form.errorFor("replyBy")}
            >
              {(aria) => (
                <Input {...aria} {...form.register("replyBy")} type="date" min={today()} />
              )}
            </Field>
            <Field
              label="Look again on"
              hint="You are reminded to say whether things improved."
              error={form.errorFor("followUpOn")}
            >
              {(aria) => (
                <Input {...aria} {...form.register("followUpOn")} type="date" min={today()} />
              )}
            </Field>
          </div>
          <Button type="submit" disabled={form.submitting}>
            {form.submitting ? <Spinner /> : null}
            {recipientIds.length > 1 ? `Save ${recipientIds.length} drafts` : "Save draft"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Only you can see a draft. Read it through on the next screen, then issue it.
          </p>
        </Card>
        <div className="space-y-4">
          {usable.length > 0 ? (
            <Card className="space-y-3 p-6">
              <div>
                <h2 className="text-sm font-semibold">Notes</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tick what to include. The person will see the words as you wrote them.
                </p>
              </div>
              {usable.map((note) => (
                <label key={note.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={noteIds.includes(note.id)}
                    onChange={(e) =>
                      form.set(
                        "noteIds",
                        e.target.checked
                          ? [...noteIds, note.id]
                          : noteIds.filter((id) => id !== note.id),
                      )
                    }
                  />
                  <span className="min-w-0">
                    <span className="block text-xs text-muted-foreground">
                      {recipientIds.length > 1 ? `${note.personName} · ` : ""}
                      {formatDate(note.day)} · {note.type}
                    </span>
                    <span className="break-words">{note.text}</span>
                  </span>
                </label>
              ))}
            </Card>
          ) : null}
          <Card className="space-y-4 p-6">
            <div>
              <h2 className="text-sm font-semibold">From the record</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Tick what to attach. It is copied into the memo as it stands on the day you issue
                it.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From" error={form.errorFor("evidence")}>
                {(aria) => <Input {...aria} {...form.register("from")} type="date" max={to} />}
              </Field>
              <Field label="To">
                {(aria) => (
                  <Input {...aria} {...form.register("to")} type="date" min={from} max={today()} />
                )}
              </Field>
            </div>
            <div className="flex flex-wrap gap-4">
              {MEMO_EVIDENCE_KINDS.map((kind) => (
                <label key={kind} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={kinds.includes(kind)}
                    onChange={(e) =>
                      form.set(
                        "kinds",
                        e.target.checked ? [...kinds, kind] : kinds.filter((k) => k !== kind),
                      )
                    }
                  />
                  {EVIDENCE_LABELS[kind]}
                </label>
              ))}
            </div>
            {chosen.length > 1 ? (
              <Select
                aria-label="Show the record of"
                value={recipientId}
                onChange={(e) => setLooking(e.target.value)}
              >
                {chosen.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {evidence.error ? <ErrorAlert error={evidence.error} /> : null}
            {recipientId === "" ? (
              <p className="text-sm text-muted-foreground">Choose a person to see theirs.</p>
            ) : found ? (
              <EvidenceView evidence={found} />
            ) : evidence.isFetching ? (
              <Spinner />
            ) : null}
          </Card>
        </div>
      </form>
      <ConfirmDialog
        open={replacing !== null}
        title="Replace what you have written?"
        description="The template's subject and memo take the place of yours."
        confirmLabel="Replace"
        onConfirm={async () => apply(replacing!)}
        onClose={() => setReplacing(null)}
      />
    </>
  );
}

const templateKey = (t: MemoTemplate) => t.readyId ?? t.id!;

/** What the last six months would suggest. The manager still decides. */
function levelHint(about: MemoFigures[]): string | undefined {
  if (about.length === 1) {
    const [{ lastLevel, suggestedLevel }] = about as [MemoFigures];
    const next = MEMO_LEVEL_LABELS[suggestedLevel].toLowerCase();
    return lastLevel
      ? `Suggested: ${next}. The last one, within six months, was a ${MEMO_LEVEL_LABELS[lastLevel].toLowerCase()}.`
      : `Suggested: ${next}. No memos in six months.`;
  }
  const had = about.filter((f) => f.lastLevel !== null).map((f) => f.name);
  return had.length > 0 ? `Had a memo in the last six months: ${had.join(", ")}.` : undefined;
}
