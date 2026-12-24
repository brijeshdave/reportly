// Author: Brijesh Dave <https://github.com/brijeshdave>
// What memos can be about, and when an unread one is chased.
import { type MemoSettings, memoSettingsSchema } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fetchMemoSettings, saveMemoSettings } from "@/services/memos.js";

const KEY = ["memos", "settings"];

export function MemoSetup() {
  const stored = useQuery({ queryKey: KEY, queryFn: fetchMemoSettings });
  return (
    <div className="max-w-2xl pt-6">
      {stored.error ? <ErrorAlert error={stored.error} /> : null}
      {stored.data ? <Editor initial={stored.data} /> : stored.isLoading ? <Spinner /> : null}
    </div>
  );
}

interface Values {
  types: string;
  remindAfterDays: string;
  replyWithinDays: string;
  followUpAfterDays: string;
  attentionAfter: string;
}

function Editor({ initial }: { initial: MemoSettings }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm<Values, MemoSettings>({
    schema: memoSettingsSchema,
    initial: {
      types: initial.types.join("\n"),
      remindAfterDays: String(initial.remindAfterDays ?? ""),
      replyWithinDays: String(initial.replyWithinDays),
      followUpAfterDays: String(initial.followUpAfterDays),
      attentionAfter: String(initial.attentionAfter),
    },
    toPayload: (v) => ({
      types: v.types.split("\n").filter((t) => t.trim() !== ""),
      remindAfterDays: v.remindAfterDays.trim() === "" ? null : Number(v.remindAfterDays),
      replyWithinDays: Number(v.replyWithinDays),
      followUpAfterDays: Number(v.followUpAfterDays),
      attentionAfter: Number(v.attentionAfter),
    }),
    // One bad line is reported as types.3; the box is one box.
    fieldName: (key) => key.split(".")[0]!,
    submit: saveMemoSettings,
    onSuccess: (result) => {
      setSaved(true);
      queryClient.setQueryData(KEY, result);
    },
  });
  return (
    <Card className="p-6">
      <form {...form.formProps} className="space-y-4">
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {saved ? <Alert tone="success">Saved.</Alert> : null}
        <Field
          label="What a memo can be about"
          hint="One on each line. Memos already written keep theirs."
          error={form.errorFor("types")}
        >
          {(aria) => <Textarea {...aria} {...form.register("types")} rows={6} />}
        </Field>
        <Field
          label="Remind after this many days unread"
          hint="Sent once. Leave empty for never."
          error={form.errorFor("remindAfterDays")}
        >
          {(aria) => (
            <Input
              {...aria}
              {...form.register("remindAfterDays")}
              className="w-32"
              inputMode="numeric"
            />
          )}
        </Field>
        {(
          [
            [
              "replyWithinDays",
              "Days to reply",
              "What a new memo offers. The writer can change it.",
            ],
            ["followUpAfterDays", "Days until you look again", "Also only what is offered."],
            [
              "attentionAfter",
              "Mark somebody as needing attention after",
              "This many notes, overdue tasks, late tasks or missed routines in 30 days.",
            ],
          ] as const
        ).map(([key, label, hint]) => (
          <Field key={key} label={label} hint={hint} error={form.errorFor(key)}>
            {(aria) => (
              <Input {...aria} {...form.register(key)} className="w-32" inputMode="numeric" />
            )}
          </Field>
        ))}
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save
        </Button>
      </form>
    </Card>
  );
}
