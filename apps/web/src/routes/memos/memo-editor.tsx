// Author: Brijesh Dave <https://github.com/brijeshdave>
// Writing a memo, with what the record says about the person beside it.
import {
  MEMO_EVIDENCE_KINDS,
  MEMO_LEVELS,
  MEMO_LEVEL_LABELS,
  type MemoDetail,
  type MemoEvidenceKind,
  type MemoInput,
  addDays,
  saveMemoSchema,
} from "@reportly/shared";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { SearchableSelect } from "@/components/searchable-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { EvidenceView } from "@/routes/memos/evidence-view.js";
import {
  createMemo,
  fetchMemoEvidence,
  fetchMemoPeople,
  fetchMemoSettings,
  updateMemo,
} from "@/services/memos.js";

const KIND_LABELS: Record<MemoEvidenceKind, string> = {
  tasks: "Overdue tasks",
  routines: "Missed routines",
  activity: "Activity",
};
const today = () => new Date().toLocaleDateString("en-CA");

interface Values {
  recipientId: string;
  type: string;
  level: string;
  subject: string;
  body: string;
  from: string;
  to: string;
  kinds: MemoEvidenceKind[];
}

export function MemoEditor({ memo, onSaved }: { memo?: MemoDetail; onSaved?: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const people = useQuery({ queryKey: ["memos", "people"], queryFn: fetchMemoPeople });
  const settings = useQuery({ queryKey: ["memos", "settings"], queryFn: fetchMemoSettings });
  const form = useForm<Values, MemoInput>({
    schema: saveMemoSchema,
    initial: {
      recipientId: memo?.recipientId ?? "",
      type: memo?.type ?? "",
      level: memo?.level ?? "reminder",
      subject: memo?.subject ?? "",
      body: memo?.body ?? "",
      from: memo?.evidenceWanted?.from ?? addDays(today(), -29),
      to: memo?.evidenceWanted?.to ?? today(),
      kinds: memo?.evidenceWanted?.kinds ?? [],
    },
    toPayload: ({ from, to, kinds, ...v }) => ({
      ...v,
      evidence: kinds.length > 0 ? { from, to, kinds } : null,
    }),
    submit: (input) => (memo ? updateMemo(memo.id, input) : createMemo(input)),
    onSuccess: async (result) => {
      const saved = result as MemoDetail;
      queryClient.setQueryData(["memos", "one", saved.id], saved);
      await queryClient.invalidateQueries({ queryKey: ["memos", "list"] });
      onSaved?.();
      if (!memo) {
        await navigate({ to: "/memos/$memoId", params: { memoId: saved.id }, replace: true });
      }
    },
  });
  const { recipientId, from, to, kinds } = form.values;
  const evidence = useQuery({
    queryKey: ["memos", "evidence", recipientId, from, to],
    queryFn: () => fetchMemoEvidence(recipientId, { from, to }),
    enabled: recipientId !== "" && from !== "" && to !== "" && from <= to,
    placeholderData: keepPreviousData,
  });
  const found = evidence.data;
  // A type since taken off the list still has to show on the draft that uses it.
  const types = [...new Set([...(settings.data?.types ?? []), ...(memo ? [memo.type] : [])])];

  return (
    <form {...form.formProps} className="grid items-start gap-4 xl:grid-cols-[3fr_2fr]">
      <Card className="space-y-4 p-6">
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {people.error ? <ErrorAlert error={people.error} /> : null}
        <Field
          label="To"
          required
          error={form.errorFor("recipientId")}
          hint={
            people.data?.length === 0
              ? "Nobody reports to you in this company. Reporting lines are set on Departments."
              : undefined
          }
        >
          {(aria) => (
            <SearchableSelect
              {...aria}
              ariaLabel="To"
              name="recipientId"
              value={recipientId}
              onChange={(next) => form.set("recipientId", next)}
              options={(people.data ?? []).map((p) => ({
                value: p.id,
                label: p.name,
                hint: p.designation ?? undefined,
              }))}
              placeholder="Choose a person"
            />
          )}
        </Field>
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
          <Field label="Level" required error={form.errorFor("level")}>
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
          hint="Say what happened, what you expect, and by when."
          error={form.errorFor("body")}
        >
          {(aria) => <Textarea {...aria} {...form.register("body")} rows={12} />}
        </Field>
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save draft
        </Button>
        <p className="text-xs text-muted-foreground">
          Only you can see a draft. Read it through on the next screen, then issue it.
        </p>
      </Card>
      <Card className="space-y-4 p-6">
        <div>
          <h2 className="text-sm font-semibold">From the record</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Tick what to attach. It is copied into the memo as it stands on the day you issue it.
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
              {KIND_LABELS[kind]}
            </label>
          ))}
        </div>
        {evidence.error ? <ErrorAlert error={evidence.error} /> : null}
        {recipientId === "" ? (
          <p className="text-sm text-muted-foreground">Choose a person to see theirs.</p>
        ) : found ? (
          <EvidenceView evidence={found} />
        ) : evidence.isFetching ? (
          <Spinner />
        ) : null}
      </Card>
    </form>
  );
}
