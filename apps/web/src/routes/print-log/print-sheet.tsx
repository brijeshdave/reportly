// Author: Brijesh Dave <https://github.com/brijeshdave>
// One day's sheet: the last counter, today's, and the pages between them.
//
// Built for walking a floor with a phone: one number per printer, Enter goes to the
// next, and nothing is lost if one of them is refused.
import {
  type MeterSource,
  type PrintSheet,
  type PrintSheetRow,
  PERMISSIONS,
  daysApart,
  formatDate,
  formatDateTime,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Printer, Trash2 } from "lucide-react";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { DayNav } from "@/components/day-nav.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Input, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { ApiError } from "@/services/http.js";
import { fetchPrintSheet, removePrintReading, savePrintSheet } from "@/services/print-log.js";

/** Said only when a counter came from somewhere other than this sheet. */
const ELSEWHERE: Partial<Record<MeterSource, string>> = {
  install: "at a cartridge change",
  removal: "at a cartridge change",
  manual: "on the device page",
};

interface Draft {
  pages: string;
  reset: boolean;
  note: string;
}

export function PrintSheetTab() {
  const [day, setDay] = useState<string | undefined>(undefined);
  const sheet = useQuery({
    queryKey: ["print-log", "sheet", day ?? "today"],
    queryFn: () => fetchPrintSheet(day),
  });
  if (sheet.isLoading) return <Spinner className="mt-6" />;
  if (sheet.error || !sheet.data) return <ErrorAlert error={sheet.error} />;
  // Keyed by the day, so numbers typed for one can never be saved onto another.
  return <Sheet key={sheet.data.day} sheet={sheet.data} onDay={setDay} />;
}

const draftOf = ({ reading }: PrintSheetRow): Draft => ({
  pages: reading ? String(reading.pages) : "",
  reset: reading?.reset ?? false,
  note: reading?.note ?? "",
});

function Sheet({ sheet, onDay }: { sheet: PrintSheet; onDay: (day: string) => void }) {
  const queryClient = useQueryClient();
  const canLog = usePermission(PERMISSIONS.PRINT_LOG_LOG);
  const canCorrect = usePermission(PERMISSIONS.PRINT_LOG_CORRECT);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [removing, setRemoving] = useState<PrintSheetRow | null>(null);
  const open = sheet.open && canLog;

  const changed = sheet.rows.flatMap((row) => {
    const draft = drafts[row.deviceId];
    if (!draft || draft.pages.trim() === "") return [];
    const was = draftOf(row);
    const same =
      draft.pages.trim() === was.pages && draft.reset === was.reset && draft.note === was.note;
    return same ? [] : [{ row, draft }];
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["print-log"] });
  const save = useMutation({
    mutationFn: () =>
      savePrintSheet(sheet.day, {
        entries: changed.map(({ row, draft }) => ({
          deviceId: row.deviceId,
          pages: Number(draft.pages),
          reset: draft.reset,
          note: draft.note.trim() || null,
        })),
      }),
    onSuccess: async () => {
      await refresh();
      setDrafts({});
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : {};
  const done = sheet.rows.filter((r) => r.reading).length;
  const notWhole = changed.some(({ draft }) => !/^\d+$/.test(draft.pages.trim()));

  const edit = (row: PrintSheetRow, change: Partial<Draft>) =>
    setDrafts((now) => ({
      ...now,
      [row.deviceId]: { ...(now[row.deviceId] ?? draftOf(row)), ...change },
    }));

  return (
    <div className="flex flex-col gap-4 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <DayNav day={sheet.day} today={sheet.today} onDay={onDay} />
        <span className="text-sm text-muted-foreground">
          {done} of {sheet.rows.length} read
        </span>
      </div>

      {!sheet.open && canLog ? (
        <Alert>This day is too far back to fill in. Ask somebody who may correct readings.</Alert>
      ) : null}
      {save.error ? <ErrorAlert error={save.error} /> : null}
      {save.isSuccess && changed.length === 0 ? <Alert tone="success">Saved.</Alert> : null}

      {sheet.rows.length === 0 ? (
        <EmptyState
          icon={Printer}
          title="No printers on the log"
          description="Somebody who manages the print log chooses them on the Setup tab."
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (changed.length > 0 && !notWhole) save.mutate();
          }}
        >
          <Card className="divide-y divide-border">
            {sheet.rows.map((row) => (
              <SheetRow
                key={row.deviceId}
                row={row}
                day={sheet.day}
                draft={drafts[row.deviceId] ?? draftOf(row)}
                error={fields[row.deviceId]}
                editable={open && (row.reading === null || row.reading.editable)}
                onEdit={(change) => edit(row, change)}
                onRemove={row.reading && canCorrect ? () => setRemoving(row) : undefined}
              />
            ))}
          </Card>
          {open ? (
            <div className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-sm">
              <Button type="submit" disabled={changed.length === 0 || notWhole || save.isPending}>
                {save.isPending ? <Spinner /> : null}
                Save {changed.length > 0 ? changed.length : ""}{" "}
                {changed.length === 1 ? "counter" : "counters"}
              </Button>
              {notWhole ? (
                <span className="text-sm text-destructive">Counters are whole numbers.</span>
              ) : null}
            </div>
          ) : null}
        </form>
      )}

      <ConfirmDialog
        open={removing !== null}
        title="Remove this reading?"
        description={`${removing?.name ?? ""} will have no counter for ${formatDate(sheet.day)}. The next reading will cover that day as well.`}
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          await removePrintReading(removing!.reading!.id);
          await refresh();
          setDrafts({});
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

function SheetRow({
  row,
  day,
  draft,
  error,
  editable,
  onEdit,
  onRemove,
}: {
  row: PrintSheetRow;
  day: string;
  draft: Draft;
  error?: string;
  editable: boolean;
  onEdit: (change: Partial<Draft>) => void;
  onRemove?: () => void;
}) {
  const typed = /^\d+$/.test(draft.pages.trim()) ? Number(draft.pages) : null;
  const lower = typed !== null && row.previous !== null && typed < row.previous.pages;
  const pages =
    typed !== null && row.previous && !lower && !draft.reset ? typed - row.previous.pages : null;
  const span = row.previous ? daysApart(row.previous.day, day) : 0;
  const place = [row.typeName, row.assetTag, row.locationName, row.departmentName]
    .filter(Boolean)
    .join(" · ");
  const errorId = `${row.deviceId}-error`;
  const mayReset = usePermission(PERMISSIONS.DEVICE_METER_RESET);
  const mayLog = usePermission(PERMISSIONS.PRINT_LOG_LOG);

  return (
    <div className="grid items-start gap-3 p-4 sm:grid-cols-[1fr_9rem_11rem_8rem_2rem]">
      <div className="min-w-0">
        <div className="text-sm font-medium">{row.name}</div>
        <div className="text-xs text-muted-foreground">{place}</div>
        {row.reading?.readByName ? (
          <div className="text-xs text-muted-foreground">
            {row.reading.readByName}, {formatDateTime(row.reading.enteredAt)}
            {ELSEWHERE[row.reading.source] ? ` · ${ELSEWHERE[row.reading.source]}` : ""}
          </div>
        ) : null}
        {row.reading?.editableUntil ? (
          <div className="text-xs text-muted-foreground">
            You can change it until {formatDateTime(row.reading.editableUntil)}
          </div>
        ) : row.reading && !editable && mayLog ? (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="h-3 w-3" aria-hidden />
            Locked
          </div>
        ) : null}
        {row.reading?.correctedAt ? (
          <div className="text-xs text-muted-foreground">
            Corrected by {row.reading.correctedByName ?? "somebody"},{" "}
            {formatDateTime(row.reading.correctedAt)}
          </div>
        ) : null}
      </div>
      <div className="text-sm">
        <div className="text-xs text-muted-foreground">Last counter</div>
        {row.previous ? (
          <>
            {row.previous.pages.toLocaleString()}
            <div className="text-xs text-muted-foreground">{formatDate(row.previous.day)}</div>
          </>
        ) : (
          "—"
        )}
      </div>
      <div>
        <Input
          inputMode="numeric"
          autoComplete="off"
          aria-label={`Counter for ${row.name}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder="Counter"
          value={draft.pages}
          disabled={!editable}
          onChange={(e) => onEdit({ pages: e.target.value.replace(/[,\s]/g, "") })}
        />
        {/* Offered only once the number has gone backwards, or it is already set. */}
        {editable && mayReset && (lower || draft.reset) ? (
          <label className="mt-1 flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={draft.reset}
              onChange={(e) => onEdit({ reset: e.target.checked })}
            />
            Counter reset
          </label>
        ) : null}
        {error ? (
          <p id={errorId} className="mt-1 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <div className="text-sm">
        <div className="text-xs text-muted-foreground">Pages</div>
        {draft.reset ? (
          <Badge tone="warning">Reset</Badge>
        ) : pages !== null ? (
          <>
            <span>{pages.toLocaleString()}</span>
            {span > 1 ? (
              <div className="text-xs text-muted-foreground">over {span} days</div>
            ) : null}
          </>
        ) : (
          "—"
        )}
      </div>
      <div>
        {onRemove ? (
          <button
            type="button"
            aria-label={`Remove the reading for ${row.name}`}
            className="rounded p-1 text-muted-foreground hover:text-destructive"
            onClick={onRemove}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}
