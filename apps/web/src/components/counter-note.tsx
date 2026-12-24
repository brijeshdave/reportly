// Author: Brijesh Dave <https://github.com/brijeshdave>
// The two things said wherever a printer's counter is typed: that it has been read today
// already, and that a lower number needs somebody allowed to call it a reset.
import { type MeterReading, PERMISSIONS, formatDateTime } from "@reportly/shared";

import { usePermission } from "@/components/can.js";

export function ReadToday({ reading }: { reading: MeterReading | null | undefined }) {
  if (!reading) return null;
  return (
    <p className="rounded-xl border border-success/30 bg-success/10 p-3 text-sm">
      Read today: <strong>{reading.pages.toLocaleString()}</strong>
      {reading.readByName ? ` by ${reading.readByName}` : ""}, {formatDateTime(reading.createdAt)}.
      Nobody needs to read it again unless it has changed.
    </p>
  );
}

export function CounterReset({
  last,
  checked,
  onChange,
}: {
  last: number;
  checked: boolean;
  onChange: (reset: boolean) => void;
}) {
  if (!usePermission(PERMISSIONS.DEVICE_METER_RESET)) {
    return (
      <p className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
        Lower than the last reading of {last.toLocaleString()}. Check the number. If the counter
        really was reset, ask a print log administrator to record it.
      </p>
    );
  }
  return (
    <label className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        The counter was reset, or this printer was replaced
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {last.toLocaleString()} was the last reading, and counters only go up. Ticking this starts
          a new series, so the gap is not counted as pages printed.
        </span>
      </span>
    </label>
  );
}
