// Author: Brijesh Dave <https://github.com/brijeshdave>
// The templates a memo can start from: the ready-made ones and your company's own.
import {
  MEMO_EVIDENCE_KINDS,
  MEMO_LEVELS,
  MEMO_LEVEL_LABELS,
  MEMO_PLACEHOLDERS,
  type MemoTemplate,
  type MemoTemplateInput,
  READY_MEMO_TEMPLATES,
  saveMemoTemplateSchema,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Badge, Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { EVIDENCE_LABELS } from "@/routes/memos/evidence-view.js";
import { LevelBadge } from "@/routes/memos/memo-badges.js";
import {
  createMemoTemplate,
  deleteMemoTemplate,
  fetchMemoSettings,
  fetchMemoTemplates,
  updateMemoTemplate,
} from "@/services/memos.js";

const KEY = ["memos", "templates"];
const BLANK: MemoTemplate = {
  id: null,
  readyId: null,
  name: "",
  type: "",
  level: "reminder",
  subject: "",
  body: "Dear {name},\n\n\n\nPlease reply by {reply_by}.\n\n{manager}",
  evidenceKinds: [],
  isActive: true,
};
/** Changing a ready-made one for the first time makes the company's own version of it. */
const save = ({ id, ...words }: MemoTemplate) =>
  id ? updateMemoTemplate(id, words) : createMemoTemplate(words);
/** Settled for good: a template is found again by this whether or not it has been changed. */
const keyOf = (t: MemoTemplate) => t.readyId ?? t.id ?? "new";
/** Whether the company's version still has the words it came with. */
const asItCame = (t: MemoTemplate) => {
  const ready = READY_MEMO_TEMPLATES.find((r) => r.readyId === t.readyId);
  return ready !== undefined && ready.body === t.body && ready.subject === t.subject;
};

export function MemoTemplates() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<MemoTemplate | null>(null);
  const templates = useQuery({ queryKey: KEY, queryFn: fetchMemoTemplates });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const flip = useMutation({
    mutationFn: (t: MemoTemplate) => save({ ...t, isActive: !t.isActive }),
    onSuccess: refresh,
  });
  const done = async () => {
    await refresh();
    setEditing(null);
  };
  return (
    <div className="flex max-w-4xl flex-col gap-3 pt-6">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Everybody who writes memos can start from these. Changing one leaves memos already written
          as they are.
        </p>
        <Button className="shrink-0" onClick={() => setEditing("new")} disabled={editing === "new"}>
          <Plus className="h-4 w-4" aria-hidden />
          New template
        </Button>
      </div>
      {templates.error ? <ErrorAlert error={templates.error} /> : null}
      {flip.error ? <ErrorAlert error={flip.error} /> : null}
      {templates.isLoading ? <Spinner /> : null}
      {editing === "new" ? (
        <Editor template={BLANK} onSaved={done} onCancel={() => setEditing(null)} />
      ) : null}
      {(templates.data ?? []).map((t) =>
        editing === keyOf(t) ? (
          <Editor key={keyOf(t)} template={t} onSaved={done} onCancel={() => setEditing(null)} />
        ) : (
          <Card key={keyOf(t)} className="p-5" role="group" aria-label={t.name}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={t.isActive ? "font-semibold" : "font-semibold text-muted-foreground"}>
                {t.name}
              </h2>
              <LevelBadge level={t.level} />
              {t.readyId ? (
                <Badge>{t.id && !asItCame(t) ? "Ready-made, changed" : "Ready-made"}</Badge>
              ) : null}
              {t.isActive ? null : <Badge tone="outline">Off</Badge>}
              <span className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setEditing(keyOf(t))}>
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={flip.isPending}
                  onClick={() => flip.mutate(t)}
                >
                  {t.isActive ? "Switch off" : "Switch on"}
                </Button>
                {t.id ? (
                  <Button variant="ghost" size="sm" onClick={() => setDeleting(t)}>
                    {t.readyId ? "Reset" : "Delete"}
                  </Button>
                ) : null}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {t.type} · {t.subject}
            </p>
          </Card>
        ),
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.readyId ? "Put it back as it came?" : "Delete this template?"}
        description={
          deleting?.readyId
            ? "Your company's changes to it are lost, and it is switched on."
            : "Memos already written from it stay as they are."
        }
        confirmLabel={deleting?.readyId ? "Reset" : "Delete"}
        destructive
        onConfirm={async () => {
          await deleteMemoTemplate(deleting!.id!);
          await refresh();
        }}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

function Editor({
  template,
  onSaved,
  onCancel,
}: {
  template: MemoTemplate;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const settings = useQuery({ queryKey: ["memos", "settings"], queryFn: fetchMemoSettings });
  const { id, ...words } = template;
  const form = useForm<Omit<MemoTemplate, "id">, MemoTemplateInput>({
    schema: saveMemoTemplateSchema,
    initial: words,
    submit: (input) => save({ id, ...input }),
    onSuccess: onSaved,
  });
  const { evidenceKinds } = form.values;
  return (
    <Card className="p-6">
      <form {...form.formProps} className="space-y-4">
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        <Field label="Template name" required error={form.errorFor("name")}>
          {(aria) => <Input {...aria} {...form.register("name")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="About"
            required
            hint="Choose one or type a new one."
            error={form.errorFor("type")}
          >
            {(aria) => (
              <>
                <Input {...aria} {...form.register("type")} list="memo-types" />
                <datalist id="memo-types">
                  {(settings.data?.types ?? []).map((type) => (
                    <option key={type} value={type} />
                  ))}
                </datalist>
              </>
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
        <Field label="Memo" required error={form.errorFor("body")}>
          {(aria) => <Textarea {...aria} {...form.register("body")} rows={12} />}
        </Field>
        <div>
          <p className="text-xs text-muted-foreground">
            Click to add a blank at the end. Each is filled in for the person when a draft is saved.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {Object.entries(MEMO_PLACEHOLDERS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                title={label}
                className="rounded-lg border border-border px-2 py-1 font-mono text-xs hover:bg-muted"
                onClick={() => form.set("body", `${form.values.body}{${key}}`)}
              >
                {`{${key}}`}
              </button>
            ))}
          </div>
        </div>
        <fieldset>
          <legend className="text-sm font-medium">Attach from the record</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {MEMO_EVIDENCE_KINDS.map((kind) => (
              <label key={kind} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={evidenceKinds.includes(kind)}
                  onChange={(e) =>
                    form.set(
                      "evidenceKinds",
                      e.target.checked
                        ? [...evidenceKinds, kind]
                        : evidenceKinds.filter((k) => k !== kind),
                    )
                  }
                />
                {EVIDENCE_LABELS[kind]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex gap-2">
          <Button type="submit" disabled={form.submitting}>
            {form.submitting ? <Spinner /> : null}
            Save template
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
