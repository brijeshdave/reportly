// Author: Brijesh Dave <https://github.com/brijeshdave>
// Closing the app for maintenance: announce it, change what it says, end it.
import {
  MAINTENANCE_WARNING_MINUTES,
  type Maintenance,
  type SaveMaintenance,
  formatDateTime,
  saveMaintenanceSchema,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Spinner, Textarea } from "@/components/ui/form.js";
import { Badge, Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fromLocalInput, toLocalInput } from "@/lib/local-input.js";
import { maintenanceQuery, queryKeys } from "@/lib/queries.js";
import { endMaintenance, saveMaintenance } from "@/services/maintenance.js";

export function MaintenanceModePage() {
  const state = useQuery(maintenanceQuery);
  return (
    <>
      <PageHeader
        title="Maintenance mode"
        description="Closes Reportly to everybody except those allowed to work during it. Others can still sign in, and see what you write here."
      />
      {state.error ? <ErrorAlert error={state.error} /> : null}
      {state.data ? (
        // Drawn afresh when it starts or ends, which changes what can be asked for.
        <Switch key={state.data.phase} state={state.data} />
      ) : state.isLoading ? (
        <Spinner />
      ) : null}
    </>
  );
}

const TONES = { off: "neutral", planned: "info", on: "warning" } as const;

function Switch({ state }: { state: Maintenance }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const keep = (result: Maintenance) => queryClient.setQueryData(queryKeys.maintenance, result);
  const { phase } = state;
  const form = useForm<
    { message: string; expectedEnd: string; warnMinutes: string },
    SaveMaintenance
  >({
    schema: saveMaintenanceSchema,
    initial: {
      message: state.message ?? "",
      expectedEnd: state.expectedEnd ? toLocalInput(state.expectedEnd) : "",
      warnMinutes: String(MAINTENANCE_WARNING_MINUTES),
    },
    toPayload: (v) => ({
      message: v.message,
      expectedEnd: v.expectedEnd ? (fromLocalInput(v.expectedEnd) ?? "") : null,
      warnMinutes: v.warnMinutes.trim() === "" ? undefined : Number(v.warnMinutes),
    }),
    submit: saveMaintenance,
    onSuccess: (result) => {
      setSaved(true);
      keep(result as Maintenance);
    },
  });
  const end = useMutation({ mutationFn: endMaintenance, onSuccess: keep });
  // With what is stored, so half-typed changes are not sent by the way.
  const now = useMutation({
    mutationFn: () =>
      saveMaintenance({
        message: state.message,
        expectedEnd: state.expectedEnd,
        warnMinutes: 0,
      }),
    onSuccess: keep,
  });
  const busy = form.submitting || end.isPending || now.isPending;
  const words = {
    off: "Off",
    planned: `Starts ${formatDateTime(state.startsAt)}`,
    on: `On since ${formatDateTime(state.startsAt)}`,
  };

  return (
    <Card className="max-w-2xl space-y-4 p-6">
      <div className="flex items-center gap-2 text-sm">
        <Badge tone={TONES[phase]}>{words[phase]}</Badge>
        {phase === "on" && state.reason === "restore" ? (
          <span className="text-muted-foreground">Started by a database restore.</span>
        ) : null}
      </div>
      <form {...form.formProps} className="space-y-4">
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {end.error ? <ErrorAlert error={end.error} /> : null}
        {now.error ? <ErrorAlert error={now.error} /> : null}
        {saved && phase !== "off" ? <Alert tone="success">Saved.</Alert> : null}
        <Field
          label="Message"
          hint="What everybody sees meanwhile, signed in or not."
          error={form.errorFor("message")}
        >
          {(props) => <Textarea {...props} {...form.register("message")} rows={3} />}
        </Field>
        <Field
          label="Expected end"
          hint="Only shown to people. Maintenance goes on until you end it."
          error={form.errorFor("expectedEnd")}
        >
          {(props) => <Input {...props} {...form.register("expectedEnd")} type="datetime-local" />}
        </Field>
        {phase === "off" ? (
          <Field
            label="Minutes of warning"
            hint="People already working see a countdown. 0 closes it at once."
            error={form.errorFor("warnMinutes")}
          >
            {(props) => (
              <Input
                {...props}
                {...form.register("warnMinutes")}
                className="w-32"
                inputMode="numeric"
              />
            )}
          </Field>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? <Spinner /> : null}
            {phase === "off" ? "Start maintenance" : "Save"}
          </Button>
          {phase === "planned" ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => now.mutate()}>
              Start now
            </Button>
          ) : null}
          {phase !== "off" ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || state.restoring}
              onClick={() => end.mutate()}
            >
              {phase === "planned" ? "Call it off" : "End maintenance"}
            </Button>
          ) : null}
        </div>
      </form>
      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        <li>
          Superadmins are always in. For others, put them in the Maintenance mode team group, or
          give them the Maintenance mode access role.
        </li>
        <li>Reminders, emails and other background work wait, and go out when it ends.</li>
        <li>Internet link webhooks are still taken, except while a database is being restored.</li>
        <li>Restoring a database starts this by itself, with no warning.</li>
      </ul>
    </Card>
  );
}
