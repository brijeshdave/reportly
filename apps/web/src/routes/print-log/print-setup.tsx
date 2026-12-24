// Author: Brijesh Dave <https://github.com/brijeshdave>
// Which printers are read every day, and when.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer, X } from "lucide-react";
import { useState } from "react";

import { DailyLogSettingsCard } from "@/components/daily-log-settings.js";
import { DeviceFilter } from "@/components/device-filter.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { deviceHint } from "@/lib/device-hint.js";
import {
  addLoggedPrinters,
  fetchLoggedPrinters,
  fetchPrintLogSettings,
  removeLoggedPrinter,
  savePrintLogSettings,
} from "@/services/print-log.js";
import { fetchDeviceTypes } from "@/services/vocabulary.js";

export function PrintSetup() {
  const queryClient = useQueryClient();
  const printers = useQuery({
    queryKey: ["print-log", "printers"],
    queryFn: fetchLoggedPrinters,
  });
  const types = useQuery({
    queryKey: ["vocabulary", "device-types", ""],
    queryFn: () => fetchDeviceTypes(undefined),
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [typeId, setTypeId] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["print-log"] });

  const add = useMutation({
    mutationFn: addLoggedPrinters,
    onSuccess: async () => {
      setPicked([]);
      setTypeId("");
      await refresh();
    },
  });
  const remove = useMutation({ mutationFn: removeLoggedPrinter, onSuccess: refresh });

  return (
    <div className="flex max-w-4xl flex-col gap-4 pt-6">
      <Card className="space-y-4 p-6">
        <div>
          <h2 className="text-sm font-semibold">Printers on the log</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Only these appear on the daily sheet. Taking one off keeps its readings.
          </p>
        </div>
        {add.error ? <ErrorAlert error={add.error} /> : null}
        {remove.error ? <ErrorAlert error={remove.error} /> : null}
        {add.data ? (
          <Alert tone="success">
            {add.data.added === 0
              ? "Those were all on the log already."
              : `${add.data.added} added.`}
          </Alert>
        ) : null}
        <div className="grid items-center gap-2 sm:grid-cols-[1fr_auto]">
          <DeviceFilter values={picked} onChange={setPicked} locationIds={[]} />
          <Button
            variant="secondary"
            disabled={picked.length === 0 || add.isPending}
            onClick={() => add.mutate({ deviceIds: picked })}
          >
            Add {picked.length > 0 ? picked.length : ""} chosen
          </Button>
          <Select
            aria-label="Every device of a type"
            value={typeId}
            onChange={(e) => setTypeId(e.target.value)}
          >
            <option value="">Or every device of a type…</option>
            {(types.data ?? []).map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </Select>
          <Button
            variant="secondary"
            disabled={!typeId || add.isPending}
            onClick={() => add.mutate({ typeId })}
          >
            Add all of them
          </Button>
        </div>

        {printers.error ? <ErrorAlert error={printers.error} /> : null}
        {printers.isLoading ? <Spinner /> : null}
        {printers.data?.length === 0 ? (
          <EmptyState icon={Printer} title="No printers yet" description="Add the ones to read." />
        ) : null}
        <ul className="divide-y divide-border">
          {(printers.data ?? []).map((printer) => (
            <li key={printer.deviceId} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{printer.name}</div>
                <div className="text-xs text-muted-foreground">
                  {deviceHint({ ...printer, identifier: null })}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Take ${printer.name} off the log`}
                className="rounded p-1 text-muted-foreground hover:text-destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate(printer.deviceId)}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <DailyLogSettingsCard
        queryKey={["print-log", "settings"]}
        load={fetchPrintLogSettings}
        save={savePrintLogSettings}
      />
    </div>
  );
}
