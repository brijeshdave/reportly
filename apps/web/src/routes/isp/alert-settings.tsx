// Author: Brijesh Dave <https://github.com/brijeshdave>
// When to chase a missing service request, and an expiring plan.
import { type IspAlerts, ispAlertsSchema } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Spinner } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fetchIspAlerts, saveIspAlerts } from "@/services/isp.js";

const KEY = ["isp", "settings"];

export function AlertSettings() {
  const stored = useQuery({ queryKey: KEY, queryFn: fetchIspAlerts });
  return (
    <div className="max-w-2xl pt-6">
      {stored.error ? <ErrorAlert error={stored.error} /> : null}
      {stored.data ? <Editor initial={stored.data} /> : stored.isLoading ? <Spinner /> : null}
    </div>
  );
}

const orNull = (text: string) => (text.trim() === "" ? null : Number(text));

function Editor({ initial }: { initial: IspAlerts }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm<Record<keyof IspAlerts, string>, IspAlerts>({
    schema: ispAlertsSchema,
    initial: {
      srAfterMinutes: String(initial.srAfterMinutes ?? ""),
      expiryNoticeDays: String(initial.expiryNoticeDays ?? ""),
    },
    toPayload: (v) => ({
      srAfterMinutes: orNull(v.srAfterMinutes),
      expiryNoticeDays: orNull(v.expiryNoticeDays),
    }),
    submit: saveIspAlerts,
    onSuccess: (result) => {
      setSaved(true);
      queryClient.setQueryData(KEY, result);
    },
  });
  return (
    <Card className="p-6">
      <form {...form.formProps} className="space-y-4">
        <h2 className="text-sm font-semibold">Reminders</h2>
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {saved ? <Alert tone="success">Saved.</Alert> : null}
        <Field
          label="Minutes down before asking about the SR"
          hint="Sent once if nobody has raised one or said it is not needed. Leave empty for never."
          error={form.errorFor("srAfterMinutes")}
        >
          {(props) => (
            <Input
              {...props}
              {...form.register("srAfterMinutes")}
              className="w-32"
              inputMode="numeric"
            />
          )}
        </Field>
        <Field
          label="Days before a plan expires"
          hint="Sent once for each expiry date. Leave empty for never."
          error={form.errorFor("expiryNoticeDays")}
        >
          {(props) => (
            <Input
              {...props}
              {...form.register("expiryNoticeDays")}
              className="w-32"
              inputMode="numeric"
            />
          )}
        </Field>
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save
        </Button>
      </form>
    </Card>
  );
}
