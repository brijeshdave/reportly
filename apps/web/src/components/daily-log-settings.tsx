// Author: Brijesh Dave <https://github.com/brijeshdave>
// Which days a daily log is expected on, and when to remind people.
import { type DailyLogSettings } from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useState } from "react";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function DailyLogSettingsCard({
  queryKey,
  load,
  save,
}: {
  queryKey: string[];
  load: () => Promise<DailyLogSettings>;
  save: (input: DailyLogSettings) => Promise<DailyLogSettings>;
}) {
  const stored = useQuery({ queryKey, queryFn: load });
  if (stored.error) return <ErrorAlert error={stored.error} />;
  if (!stored.data) return <Spinner />;
  return <Editor queryKey={queryKey} initial={stored.data} save={save} />;
}

function Editor({
  queryKey,
  initial,
  save,
}: {
  queryKey: string[];
  initial: DailyLogSettings;
  save: (input: DailyLogSettings) => Promise<DailyLogSettings>;
}) {
  const queryClient = useQueryClient();
  const [days, setDays] = useState(initial.days);
  const [remindAt, setRemindAt] = useState(initial.remindAt);
  const saving = useMutation({
    mutationFn: () => save({ days, remindAt }),
    onSuccess: (saved) => queryClient.setQueryData(queryKey, saved),
  });

  return (
    <Card className="space-y-4 p-6">
      <h2 className="text-sm font-semibold">When it is expected</h2>
      {saving.error ? <ErrorAlert error={saving.error} /> : null}
      {saving.isSuccess ? <Alert tone="success">Saved.</Alert> : null}
      <LogDays days={days} onChange={setDays} />
      <Field
        label="Remind people at"
        hint="In this company's time zone, if anything is still to do."
      >
        {(props) => <HourSelect {...props} value={remindAt} onChange={setRemindAt} />}
      </Field>
      <Button disabled={days.length === 0 || saving.isPending} onClick={() => saving.mutate()}>
        {saving.isPending ? <Spinner /> : null}
        Save
      </Button>
    </Card>
  );
}

export function LogDays({
  days,
  onChange,
}: {
  days: number[];
  onChange: (days: number[]) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Days</legend>
      <div className="flex flex-wrap gap-4">
        {WEEKDAYS.map((label, i) => (
          <label key={label} className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={days.includes(i + 1)}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...days, i + 1].sort() : days.filter((d) => d !== i + 1),
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        A day left out is never counted as missed.
      </p>
    </fieldset>
  );
}

export function HourSelect({
  value,
  onChange,
  ...props
}: {
  value: number | null;
  onChange: (hour: number | null) => void;
} & Omit<ComponentProps<typeof Select>, "value" | "onChange">) {
  return (
    <Select
      {...props}
      className="w-48"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      <option value="">Never</option>
      {Array.from({ length: 24 }, (_, hour) => (
        <option key={hour} value={hour}>
          {String(hour).padStart(2, "0")}:00
        </option>
      ))}
    </Select>
  );
}
