// Author: Brijesh Dave <https://github.com/brijeshdave>
// Which volumes are recorded every day, how big they are, and when to warn.
import {
  type CreateVolume,
  GB_PER_UNIT,
  STORAGE_UNITS,
  type StorageUnit,
  type StorageVolume,
  createVolumeSchema,
  formatStorage,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HardDrive, Pencil, Plus, X } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { DailyLogSettingsCard } from "@/components/daily-log-settings.js";
import { SearchableSelect } from "@/components/searchable-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { useDebounced } from "@/hooks/use-debounced.js";
import { useForm } from "@/hooks/use-form.js";
import { deviceHint } from "@/lib/device-hint.js";
import { searchDevices } from "@/services/assets.js";
import {
  createVolume,
  fetchStorageLogSettings,
  fetchVolumes,
  removeVolume,
  saveStorageLogSettings,
  updateVolume,
} from "@/services/storage-log.js";

export function StorageSetup() {
  const queryClient = useQueryClient();
  const volumes = useQuery({ queryKey: ["storage-log", "volumes"], queryFn: fetchVolumes });
  const [editing, setEditing] = useState<StorageVolume | "new" | null>(null);
  const [removing, setRemoving] = useState<StorageVolume | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["storage-log"] });
  const remove = useMutation({ mutationFn: removeVolume, onSuccess: refresh });
  const done = async () => {
    setEditing(null);
    await refresh();
  };

  return (
    <div className="flex max-w-4xl flex-col gap-4 pt-6">
      <Card className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold">Volumes on the log</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Add each volume you made on a NAS or server. The device must be in Devices first.
            </p>
          </div>
          {editing === null ? (
            <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" aria-hidden />
              Add a volume
            </Button>
          ) : null}
        </div>
        {editing === "new" ? <VolumeForm onDone={done} onCancel={() => setEditing(null)} /> : null}
        {volumes.error ? <ErrorAlert error={volumes.error} /> : null}
        {volumes.isLoading ? <Spinner /> : null}
        {volumes.data?.length === 0 && editing === null ? (
          <EmptyState
            icon={HardDrive}
            title="No volumes yet"
            description="Add the ones to watch."
          />
        ) : null}
        <ul className="divide-y divide-border">
          {(volumes.data ?? []).map((volume) => {
            const label = `${volume.deviceName} ${volume.name}`;
            if (editing !== "new" && editing?.id === volume.id) {
              return (
                <li key={volume.id} className="py-3">
                  <VolumeForm volume={volume} onDone={done} onCancel={() => setEditing(null)} />
                </li>
              );
            }
            return (
              <li key={volume.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{label}</div>
                  <div className="text-xs text-muted-foreground">
                    {[
                      formatStorage(volume.capacityGb),
                      `warns at ${volume.warnPercent}%, critical at ${volume.criticalPercent}%`,
                      volume.locationName,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Edit ${label}`}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                  onClick={() => setEditing(volume)}
                >
                  <Pencil className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={`Take ${label} off the log`}
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  onClick={() => setRemoving(volume)}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
      <DailyLogSettingsCard
        queryKey={["storage-log", "settings"]}
        load={fetchStorageLogSettings}
        save={saveStorageLogSettings}
      />
      <ConfirmDialog
        open={removing !== null}
        title="Take this volume off the log?"
        description="Its readings are kept. Add it again under the same name and they come back with it."
        confirmLabel="Take off"
        onConfirm={async () => {
          await remove.mutateAsync(removing!.id);
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

interface VolumeValues {
  deviceId: string;
  name: string;
  /** Typed in the unit beside it. */
  size: string;
  unit: StorageUnit;
  warnPercent: string;
  criticalPercent: string;
}

function VolumeForm({
  volume,
  onDone,
  onCancel,
}: {
  volume?: StorageVolume;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const term = useDebounced(query, 250);
  const devices = useQuery({
    queryKey: ["devices", "filter", term, []],
    queryFn: () => searchDevices(term),
    enabled: !volume,
    placeholderData: (previous) => previous,
  });
  const form = useForm<VolumeValues, CreateVolume>({
    schema: createVolumeSchema,
    initial: {
      deviceId: volume?.deviceId ?? "",
      name: volume?.name ?? "",
      size: volume ? String(+(volume.capacityGb / GB_PER_UNIT[volume.unit]).toFixed(3)) : "",
      unit: volume?.unit ?? "TB",
      warnPercent: String(volume?.warnPercent ?? 80),
      criticalPercent: String(volume?.criticalPercent ?? 90),
    },
    toPayload: ({ size, ...v }) => ({
      ...v,
      capacityGb: size.trim() === "" ? undefined : Number(size) * GB_PER_UNIT[v.unit],
      warnPercent: Number(v.warnPercent),
      criticalPercent: Number(v.criticalPercent),
    }),
    fieldName: (key) => (key === "capacityGb" ? "size" : key),
    submit: ({ deviceId, ...rest }) =>
      volume ? updateVolume(volume.id, rest) : createVolume({ deviceId, ...rest }),
    onSuccess: onDone,
  });

  return (
    <form {...form.formProps} className="space-y-4 rounded-xl border border-border p-4">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {volume ? null : (
          <Field label="Device" required error={form.errorFor("deviceId")}>
            {(props) => (
              <SearchableSelect
                {...props}
                ariaLabel="Device"
                name="deviceId"
                value={form.values.deviceId}
                onChange={(next) => form.set("deviceId", next)}
                options={(devices.data ?? []).map((d) => ({
                  value: d.id,
                  label: d.name,
                  hint: deviceHint(d),
                }))}
                onQueryChange={setQuery}
                placeholder="Choose the NAS or server"
              />
            )}
          </Field>
        )}
        <Field label="Volume" required error={form.errorFor("name")}>
          {(props) => <Input {...props} {...form.register("name")} placeholder="Volume 1" />}
        </Field>
        <Field
          label="Size"
          required
          error={form.errorFor("size")}
          hint={volume ? "Past readings keep the size they were taken at." : undefined}
        >
          {(props) => (
            <div className="flex gap-2">
              <Input {...props} {...form.register("size")} inputMode="decimal" />
              <Select
                aria-label="Unit"
                className="w-24"
                value={form.values.unit}
                onChange={(e) => form.set("unit", e.target.value as StorageUnit)}
              >
                {STORAGE_UNITS.map((unit) => (
                  <option key={unit}>{unit}</option>
                ))}
              </Select>
            </div>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Warn at %" required error={form.errorFor("warnPercent")}>
            {(props) => <Input {...props} {...form.register("warnPercent")} inputMode="numeric" />}
          </Field>
          <Field label="Critical at %" required error={form.errorFor("criticalPercent")}>
            {(props) => (
              <Input {...props} {...form.register("criticalPercent")} inputMode="numeric" />
            )}
          </Field>
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          {volume ? "Save volume" : "Add volume"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
