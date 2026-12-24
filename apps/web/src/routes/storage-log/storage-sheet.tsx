// Author: Brijesh Dave <https://github.com/brijeshdave>
// One day's sheet: what each volume held last time, and what it holds now.
//
// Figures are typed in the unit the volume is known by and sent in GB.
import {
  GB_PER_UNIT,
  PERMISSIONS,
  type StorageSheet,
  type StorageSheetRow,
  formatDate,
  formatStorage,
  percentUsed,
  storageLevel,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HardDrive, Trash2 } from "lucide-react";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { DayNav } from "@/components/day-nav.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Input, Spinner } from "@/components/ui/form.js";
import { Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { LevelBadge } from "@/routes/storage-log/level-badge.js";
import { ApiError } from "@/services/http.js";
import {
  fetchStorageSheet,
  removeStorageReading,
  saveStorageSheet,
} from "@/services/storage-log.js";

export function StorageSheetTab() {
  const [day, setDay] = useState<string | undefined>(undefined);
  const sheet = useQuery({
    queryKey: ["storage-log", "sheet", day ?? "today"],
    queryFn: () => fetchStorageSheet(day),
  });
  if (sheet.isLoading) return <Spinner className="mt-6" />;
  if (sheet.error || !sheet.data) return <ErrorAlert error={sheet.error} />;
  // Keyed by the day, so figures typed for one can never be saved onto another.
  return <Sheet key={sheet.data.day} sheet={sheet.data} onDay={setDay} />;
}

const inUnit = (row: StorageSheetRow, gb: number) =>
  String(+(gb / GB_PER_UNIT[row.unit]).toFixed(3));
const savedText = (row: StorageSheetRow) => (row.reading ? inUnit(row, row.reading.usedGb) : "");
const isNumber = (text: string) => /^\d+(\.\d+)?$/.test(text.trim());

function Sheet({ sheet, onDay }: { sheet: StorageSheet; onDay: (day: string) => void }) {
  const queryClient = useQueryClient();
  const canLog = usePermission(PERMISSIONS.STORAGE_LOG_LOG);
  const canCorrect = usePermission(PERMISSIONS.STORAGE_LOG_CORRECT);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<StorageSheetRow | null>(null);
  const open = sheet.open && canLog;

  const changed = sheet.rows.flatMap((row) => {
    const text = (drafts[row.id] ?? "").trim();
    return text === "" || text === savedText(row) ? [] : [{ row, text }];
  });
  const wrong = changed.some(({ text }) => !isNumber(text));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["storage-log"] });
  const save = useMutation({
    mutationFn: () =>
      saveStorageSheet(sheet.day, {
        entries: changed.map(({ row, text }) => ({
          volumeId: row.id,
          usedGb: Number(text) * GB_PER_UNIT[row.unit],
          note: row.reading?.note ?? null,
        })),
      }),
    onSuccess: async () => {
      await refresh();
      setDrafts({});
    },
  });
  const fields = save.error instanceof ApiError ? save.error.fields : {};
  const done = sheet.rows.filter((r) => r.reading).length;

  return (
    <div className="flex flex-col gap-4 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <DayNav day={sheet.day} today={sheet.today} onDay={onDay} />
        <span className="text-sm text-muted-foreground">
          {done} of {sheet.rows.length} recorded
        </span>
      </div>

      {!sheet.open && canLog ? (
        <Alert>This day is too far back to fill in. Ask somebody who may correct readings.</Alert>
      ) : null}
      {save.error ? <ErrorAlert error={save.error} /> : null}
      {save.isSuccess && changed.length === 0 ? <Alert tone="success">Saved.</Alert> : null}

      {sheet.rows.length === 0 ? (
        <EmptyState
          icon={HardDrive}
          title="No volumes on the log"
          description="Somebody who manages the storage log adds them on the Setup tab."
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (changed.length > 0 && !wrong) save.mutate();
          }}
        >
          <Card className="divide-y divide-border">
            {sheet.rows.map((row) => (
              <SheetRow
                key={row.id}
                row={row}
                text={drafts[row.id] ?? savedText(row)}
                error={fields[row.id]}
                editable={open && (row.reading === null || row.reading.editable)}
                onEdit={(text) => setDrafts((now) => ({ ...now, [row.id]: text }))}
                onRemove={row.reading && canCorrect ? () => setRemoving(row) : undefined}
              />
            ))}
          </Card>
          {open ? (
            <div className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-sm">
              <Button type="submit" disabled={changed.length === 0 || wrong || save.isPending}>
                {save.isPending ? <Spinner /> : null}
                Save {changed.length > 0 ? changed.length : ""}{" "}
                {changed.length === 1 ? "figure" : "figures"}
              </Button>
              {wrong ? (
                <span className="text-sm text-destructive">Type a number, such as 10.5.</span>
              ) : null}
            </div>
          ) : null}
        </form>
      )}

      <ConfirmDialog
        open={removing !== null}
        title="Remove this figure?"
        description={`${removing?.deviceName ?? ""} ${removing?.name ?? ""} will have nothing recorded for ${formatDate(sheet.day)}.`}
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          await removeStorageReading(removing!.reading!.id);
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
  text,
  error,
  editable,
  onEdit,
  onRemove,
}: {
  row: StorageSheetRow;
  text: string;
  error?: string;
  editable: boolean;
  onEdit: (text: string) => void;
  onRemove?: () => void;
}) {
  const size = row.reading?.capacityGb ?? row.capacityGb;
  const usedGb = isNumber(text) ? Number(text) * GB_PER_UNIT[row.unit] : null;
  const percent = usedGb === null ? null : percentUsed(usedGb, size);
  const change = usedGb !== null && row.previous ? usedGb - row.previous.usedGb : null;
  const label = `${row.deviceName} ${row.name}`;
  const errorId = `${row.id}-error`;

  return (
    <div className="grid items-start gap-3 p-4 sm:grid-cols-[1fr_9rem_12rem_10rem_2rem]">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">
          {[formatStorage(size), row.assetTag, row.locationName].filter(Boolean).join(" · ")}
        </div>
        {row.reading?.readByName ? (
          <div className="text-xs text-muted-foreground">Recorded by {row.reading.readByName}</div>
        ) : null}
      </div>
      <div className="text-sm">
        <div className="text-xs text-muted-foreground">Last time</div>
        {row.previous ? (
          <>
            <span>{formatStorage(row.previous.usedGb)}</span>
            <div className="text-xs text-muted-foreground">{formatDate(row.previous.day)}</div>
          </>
        ) : (
          "—"
        )}
      </div>
      <div>
        <div className="flex items-center gap-2">
          <Input
            inputMode="decimal"
            autoComplete="off"
            aria-label={`Used on ${label}, in ${row.unit}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder="Used"
            value={text}
            disabled={!editable}
            onChange={(e) => onEdit(e.target.value.replace(/[,\s]/g, ""))}
          />
          <span className="text-sm text-muted-foreground">{row.unit}</span>
        </div>
        {error ? (
          <p id={errorId} className="mt-1 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <div className="text-sm">
        <div className="mb-1 text-xs text-muted-foreground">Full</div>
        {percent === null ? (
          "—"
        ) : (
          <LevelBadge percent={percent} level={storageLevel(percent, row)} />
        )}
        {change !== null ? (
          <div className="mt-1 text-xs text-muted-foreground">
            {change > 0 ? "+" : ""}
            {formatStorage(change)} since last time
          </div>
        ) : null}
      </div>
      <div>
        {onRemove ? (
          <button
            type="button"
            aria-label={`Remove the figure for ${label}`}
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
