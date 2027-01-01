// Author: Brijesh Dave <https://github.com/brijeshdave>
// Setting a printer's counter to what its display says, whatever Reportly has.
import { type PrintSheetRow, setCounterSchema } from "@reportly/shared";
import { useQueryClient } from "@tanstack/react-query";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Spinner } from "@/components/ui/form.js";
import { Button } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { setPrinterCounter } from "@/services/print-log.js";

/** Inside the sheet's own form, so it is not one itself: Enter is taken here. */
export function SetCounter({ row, onClose }: { row: PrintSheetRow; onClose: () => void }) {
  const queryClient = useQueryClient();
  const now = row.counterSet?.to ?? row.reading?.pages ?? row.previous?.pages ?? null;
  const form = useForm({
    schema: setCounterSchema,
    initial: { pages: "", note: "" },
    toPayload: (v) => ({
      pages: v.pages.trim() === "" ? NaN : Number(v.pages.replace(/[,\s]/g, "")),
      note: v.note.trim() || null,
    }),
    submit: (input) => setPrinterCounter(row.deviceId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["print-log"] });
      await queryClient.invalidateQueries({ queryKey: ["devices", row.deviceId, "meter"] });
      onClose();
    },
  });

  return (
    <div
      role="group"
      aria-label={`Set the counter of ${row.name}`}
      className="space-y-3 rounded-xl border border-border bg-muted/40 p-4 sm:col-span-full"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <p className="text-sm">
        Reportly has <strong>{now === null ? "no counter yet" : now.toLocaleString()}</strong>. Type
        what the printer shows now. Any number is accepted, and pages are counted from it.
      </p>
      <p className="text-xs text-muted-foreground">
        The change is kept with your name. A cartridge in the printer now will show its pages as not
        known, because it was counted from the old number.
      </p>
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-44">
          <Field label="Counter now" required error={form.errorFor("pages")}>
            {(props) => (
              <Input {...props} {...form.register("pages")} inputMode="numeric" autoFocus />
            )}
          </Field>
        </div>
        <div className="min-w-48 flex-1">
          <Field label="Reason" error={form.errorFor("note")}>
            {(props) => <Input {...props} {...form.register("note")} placeholder="Optional" />}
          </Field>
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={form.submitting}
          onClick={() => void form.handleSubmit()}
        >
          {form.submitting ? <Spinner /> : null}
          Set counter
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
