// Author: Brijesh Dave <https://github.com/brijeshdave>
// When counters are expected, and who hears next while some are still not in.
import {
  type PrintLogSettings,
  type SavePrintLogSettings,
  printLogSettingsSchema,
} from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { HourSelect, LogDays } from "@/components/daily-log-settings.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fetchDepartments } from "@/services/departments.js";
import { fetchLocations } from "@/services/locations.js";
import { fetchPrintLogSettings, savePrintLogSettings } from "@/services/print-log.js";

const KEY = ["print-log", "settings"];
const EDIT_TIMES: [number | null, string][] = [
  [0, "Not at all, once saved"],
  [15, "15 minutes"],
  [30, "30 minutes"],
  [60, "1 hour"],
  [120, "2 hours"],
  [240, "4 hours"],
  [480, "8 hours"],
  [null, "The rest of that day"],
];
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function PrintLogTimes() {
  const stored = useQuery({ queryKey: KEY, queryFn: fetchPrintLogSettings });
  if (stored.error) return <ErrorAlert error={stored.error} />;
  if (!stored.data) return <Spinner />;
  return <Editor initial={stored.data} />;
}

function Grace({
  id,
  value,
  after,
  onChange,
}: {
  id: string;
  value: number | null;
  /** The hour it is counted from, or null while that step is off. */
  after: number | null;
  onChange: (hours: number | null) => void;
}) {
  return (
    <Select
      id={id}
      className="w-48"
      disabled={after === null}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      <option value="">Never</option>
      {Array.from({ length: 12 }, (_, i) => i + 1)
        .filter((hours) => hours === value || (after ?? 0) + hours <= 23)
        .map((hours) => (
          <option key={hours} value={hours}>
            {hours} {hours === 1 ? "hour" : "hours"} later
            {after === null ? "" : `, at ${clock((after + hours) % 24)}`}
          </option>
        ))}
    </Select>
  );
}

function Editor({ initial }: { initial: PrintLogSettings }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const departments = useQuery({ queryKey: ["departments", "list"], queryFn: fetchDepartments });
  const sites = useQuery({ queryKey: ["locations", "active-company"], queryFn: fetchLocations });
  const form = useForm<PrintLogSettings, SavePrintLogSettings>({
    schema: printLogSettingsSchema,
    initial,
    toPayload: (v) => v,
    submit: savePrintLogSettings,
    onSuccess: (result) => {
      setSaved(true);
      queryClient.setQueryData(KEY, result);
    },
  });
  const { days, remindAt, managerAfter, headAfter, headDepartmentId, editMinutes } = form.values;
  const managerAt = remindAt !== null && managerAfter !== null ? remindAt + managerAfter : null;
  const unmanaged = (sites.data ?? []).filter(
    (s) => s.status === "active" && !s.isRemote && s.managers.length === 0,
  );

  return (
    <Card className="space-y-4 p-6">
      <form {...form.formProps} className="space-y-4">
        <h2 className="text-sm font-semibold">When it is expected</h2>
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {saved ? <Alert tone="success">Saved.</Alert> : null}
        <LogDays days={days} onChange={(next) => form.set("days", next)} />
        <Field
          label="Remind people at"
          hint="In this company's time zone, about the printers at their own sites still to read."
          error={form.errorFor("remindAt")}
        >
          {(props) => (
            <HourSelect
              {...props}
              value={remindAt}
              onChange={(hour) => {
                form.set("remindAt", hour);
                // The later steps count from this one, so they cannot outlive it.
                if (hour === null) {
                  form.set("managerAfter", null);
                  form.set("headAfter", null);
                }
              }}
            />
          )}
        </Field>
        <Field
          label="Then tell the site manager"
          hint="If some are still not read. Site managers are set on the company's Locations tab."
          error={form.errorFor("managerAfter")}
        >
          {({ id }) => (
            <Grace
              id={id}
              value={managerAfter}
              after={remindAt}
              onChange={(hours) => {
                form.set("managerAfter", hours);
                if (hours === null) form.set("headAfter", null);
              }}
            />
          )}
        </Field>
        {managerAfter !== null && unmanaged.length > 0 ? (
          <Alert tone="warning">
            No site manager yet: {unmanaged.map((s) => s.name).join(", ")}. Print log administrators
            are told about these instead.
          </Alert>
        ) : null}
        <Field label="Then tell the head of department" error={form.errorFor("headAfter")}>
          {({ id }) => (
            <Grace
              id={id}
              value={headAfter}
              after={managerAt}
              onChange={(hours) => form.set("headAfter", hours)}
            />
          )}
        </Field>
        {headAfter !== null ? (
          <Field
            label="Head of which department?"
            required
            hint="Whoever has the rank Head of Department there."
            error={form.errorFor("headDepartmentId")}
          >
            {(props) => (
              <Select
                {...props}
                className="w-72"
                value={headDepartmentId ?? ""}
                onChange={(e) => form.set("headDepartmentId", e.target.value || null)}
              >
                <option value="">Choose</option>
                {(departments.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        <Field
          label="A counter can be changed for"
          hint="By whoever typed it. After that, only by somebody with print-log:correct, such as a Print log admin."
          error={form.errorFor("editMinutes")}
        >
          {(props) => (
            <Select
              {...props}
              className="w-72"
              value={editMinutes ?? "day"}
              onChange={(e) =>
                form.set("editMinutes", e.target.value === "day" ? null : Number(e.target.value))
              }
            >
              {EDIT_TIMES.map(([minutes, label]) => (
                <option key={label} value={minutes ?? "day"}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Button type="submit" disabled={days.length === 0 || form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save
        </Button>
      </form>
    </Card>
  );
}
