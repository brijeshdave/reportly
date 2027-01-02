// Author: Brijesh Dave <https://github.com/brijeshdave>
// When to chase a missing service request and an expiring plan, and what a short outage is.
import { type IspAlerts, ispAlertsSchema } from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { useIspRefresh } from "@/routes/isp/use-isp.js";
import {
  countShortOutages,
  fetchIspAlerts,
  resolveShortOutages,
  saveIspAlerts,
} from "@/services/isp.js";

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

interface Values {
  srAfterMinutes: string;
  expiryNoticeDays: string;
  shortSeconds: string;
  unit: "1" | "60";
  autoResolve: boolean;
  holdAlerts: boolean;
}

function Editor({ initial }: { initial: IspAlerts }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const unit = initial.shortSeconds % 60 === 0 ? "60" : "1";
  const form = useForm<Values, IspAlerts>({
    schema: ispAlertsSchema,
    initial: {
      srAfterMinutes: String(initial.srAfterMinutes ?? ""),
      expiryNoticeDays: String(initial.expiryNoticeDays ?? ""),
      shortSeconds: String(initial.shortSeconds / Number(unit)),
      unit,
      autoResolve: initial.autoResolve,
      holdAlerts: initial.holdAlerts,
    },
    toPayload: (v) => ({
      srAfterMinutes: orNull(v.srAfterMinutes),
      expiryNoticeDays: orNull(v.expiryNoticeDays),
      shortSeconds: (orNull(v.shortSeconds) ?? NaN) * Number(v.unit),
      autoResolve: v.autoResolve,
      holdAlerts: v.holdAlerts,
    }),
    submit: saveIspAlerts,
    onSuccess: (result) => {
      setSaved(true);
      queryClient.setQueryData(KEY, result);
    },
  });
  const tick = (key: "autoResolve" | "holdAlerts", label: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={form.values[key]}
        onChange={(e) => form.set(key, e.target.checked)}
      />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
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
        <h2 className="border-t border-border pt-4 text-sm font-semibold">Short outages</h2>
        <Field
          label="An outage is short if it lasts no longer than"
          error={form.errorFor("shortSeconds")}
        >
          {(props) => (
            <div className="flex gap-2">
              <Input
                {...props}
                {...form.register("shortSeconds")}
                className="w-32"
                inputMode="numeric"
              />
              <Select aria-label="Unit" className="w-auto" {...form.register("unit")}>
                <option value="1">seconds</option>
                <option value="60">minutes</option>
              </Select>
            </div>
          )}
        </Field>
        {tick(
          "autoResolve",
          "Resolve short outages by themselves",
          "Once the link is back. They show as Auto with the cause filled in, need no SR, and still count in the uptime.",
        )}
        {tick(
          "holdAlerts",
          "Wait before saying a link is down",
          "Nobody is told of an outage until it has lasted longer than a short one.",
        )}
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save
        </Button>
      </form>
      <PastOutages />
    </Card>
  );
}

/** The limit, applied to what was there before it was chosen. */
function PastOutages() {
  const refresh = useIspRefresh();
  const count = useMutation({ mutationFn: countShortOutages });
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const found = count.data?.count ?? 0;
  return (
    <div className="mt-6 space-y-3 border-t border-border pt-4">
      <h2 className="text-sm font-semibold">Past short outages</h2>
      <p className="text-xs text-muted-foreground">
        Resolve those already recorded, using the saved limit. Any with an SR, a cause, notes or
        files are left alone.
      </p>
      {count.error ? <ErrorAlert error={count.error} /> : null}
      {done !== null ? <Alert tone="success">Resolved {done}.</Alert> : null}
      {count.data && found === 0 && done === null ? (
        <Alert>There are none to resolve.</Alert>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        disabled={count.isPending}
        onClick={() => {
          setDone(null);
          count.mutate(undefined, { onSuccess: (r) => setAsking(r.count > 0) });
        }}
      >
        Find them
      </Button>
      <ConfirmDialog
        open={asking}
        title={`Resolve ${found} past ${found === 1 ? "outage" : "outages"}?`}
        description="Each is marked Auto. Any of them can be reopened."
        confirmLabel="Resolve"
        onConfirm={async () => {
          setDone((await resolveShortOutages()).count);
          setAsking(false);
          await refresh();
        }}
        onClose={() => setAsking(false)}
      />
    </div>
  );
}
