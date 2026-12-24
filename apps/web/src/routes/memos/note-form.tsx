// Author: Brijesh Dave <https://github.com/brijeshdave>
// Writing down what happened, about one person or several.
import { type MemoNote, type SaveMemoNotes, saveMemoNotesSchema } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { MultiSelect } from "@/components/multi-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { refreshMemos } from "@/routes/memos/refresh.js";
import {
  addMemoNotes,
  fetchMemoPeople,
  fetchMemoSettings,
  updateMemoNote,
} from "@/services/memos.js";

const today = () => new Date().toLocaleDateString("en-CA");

export function NoteForm({
  note,
  personId,
  onDone,
}: {
  /** The one being changed. */
  note?: MemoNote;
  /** Who it is about, where the page is already about them. */
  personId?: string;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const fixed = note?.personId ?? personId;
  const people = useQuery({
    queryKey: ["memos", "people"],
    queryFn: fetchMemoPeople,
    enabled: !fixed,
  });
  const settings = useQuery({ queryKey: ["memos", "settings"], queryFn: fetchMemoSettings });
  const types = [...new Set([...(settings.data?.types ?? []), ...(note ? [note.type] : [])])];
  const form = useForm<SaveMemoNotes, SaveMemoNotes>({
    schema: saveMemoNotesSchema,
    initial: {
      personIds: fixed ? [fixed] : [],
      type: note?.type ?? "",
      day: note?.day ?? today(),
      text: note?.text ?? "",
    },
    submit: ({ personIds, ...words }) =>
      note ? updateMemoNote(note.id, words) : addMemoNotes({ personIds, ...words }),
    onSuccess: async () => {
      await refreshMemos(queryClient);
      onDone();
    },
  });
  return (
    <Card className="p-6">
      <form {...form.formProps} className="space-y-4">
        <h2 className="text-sm font-semibold">{note ? "Change the note" : "Add a note"}</h2>
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {fixed ? null : (
          <Field label="Who" required error={form.errorFor("personIds")}>
            {(aria) => (
              <MultiSelect
                {...aria}
                name="personIds"
                ariaLabel="Who"
                placeholder="Choose one or more people"
                values={form.values.personIds}
                onChange={(next) => form.set("personIds", next)}
                options={(people.data ?? []).map((p) => ({
                  value: p.id,
                  label: p.name,
                  hint: p.designation ?? undefined,
                }))}
              />
            )}
          </Field>
        )}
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
          <Field label="Day" required error={form.errorFor("day")}>
            {(aria) => <Input {...aria} {...form.register("day")} type="date" max={today()} />}
          </Field>
        </div>
        <Field
          label="What happened"
          required
          hint="Only you and the managers above you can see this. The person sees it only if you use it in a memo."
          error={form.errorFor("text")}
        >
          {(aria) => <Textarea {...aria} {...form.register("text")} rows={3} />}
        </Field>
        <div className="flex gap-2">
          <Button type="submit" disabled={form.submitting}>
            {form.submitting ? <Spinner /> : null}
            Save note
          </Button>
          <Button variant="secondary" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
