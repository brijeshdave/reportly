// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every link with whether it is up now. Those that are down come first.
import {
  type IspLink,
  PERMISSIONS,
  type RecordSignal,
  formatDate,
  formatDateTime,
  recordSignalSchema,
} from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileUp, Globe, Plus } from "lucide-react";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { ImportDialog } from "@/components/import-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner } from "@/components/ui/form.js";
import { Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fromLocalInput, toLocalInput } from "@/lib/local-input.js";
import { StateBadge } from "@/routes/isp/state-badge.js";
import { downloadLinkTemplate, fetchLinks, importLinks, recordSignal } from "@/services/isp.js";

const ORDER = { down: 0, unknown: 1, up: 2 };

export function LinksTab() {
  const queryClient = useQueryClient();
  const canManage = usePermission(PERMISSIONS.ISP_MANAGE);
  const canLog = usePermission(PERMISSIONS.ISP_LOG);
  const [importing, setImporting] = useState(false);
  const [recording, setRecording] = useState<string | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const links = useQuery({
    queryKey: ["isp", "links"],
    queryFn: fetchLinks,
    // Somebody leaves this open to watch it.
    refetchInterval: 60_000,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["isp"] });
  const all = links.data ?? [];
  const ended = all.filter((l) => l.status === "discontinued").length;
  const shown = all
    .filter((l) => showEnded || l.status === "active")
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name));

  return (
    <div className="flex flex-col gap-4 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        {canManage ? (
          <>
            <Link
              to="/isp/links/$linkId"
              params={{ linkId: "new" }}
              className="brand-gradient inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary-foreground"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add a link
            </Link>
            <Button variant="secondary" size="sm" onClick={() => setImporting(true)}>
              <FileUp className="h-4 w-4" aria-hidden />
              Import
            </Button>
          </>
        ) : null}
        {ended > 0 ? (
          <label className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={showEnded}
              onChange={(e) => setShowEnded(e.target.checked)}
            />
            Show {ended} discontinued
          </label>
        ) : null}
      </div>
      {links.error ? <ErrorAlert error={links.error} /> : null}
      {links.isLoading ? <Spinner /> : null}
      {links.data?.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No links yet"
          description="Add each connection, or import the sheet you keep them in."
        />
      ) : null}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((link) => (
          <li key={link.id}>
            <Card className="flex h-full flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    to="/isp/links/$linkId"
                    params={{ linkId: link.id }}
                    className="font-medium hover:underline"
                  >
                    {link.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {[
                      link.provider,
                      link.locationName,
                      link.priority === "backup" ? "Backup" : null,
                      link.bandwidthMbps ? `${link.bandwidthMbps} Mbps` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {link.status === "active" ? (
                  <StateBadge state={link.state} />
                ) : (
                  <span className="text-xs text-muted-foreground">Discontinued</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {link.stateSince && link.state !== "unknown"
                  ? `Since ${formatDateTime(link.stateSince)}`
                  : link.webhooks.length > 0
                    ? "Waiting for the first signal"
                    : "No webhook yet"}
                {link.planExpiry ? ` · Plan until ${formatDate(link.planExpiry)}` : ""}
              </p>
              {link.webhooks.some((h) => h.silent) ? (
                <p className="text-xs text-warning">
                  Not heard from:{" "}
                  {link.webhooks
                    .filter((h) => h.silent)
                    .map((h) => h.name)
                    .join(", ")}
                </p>
              ) : null}
              {canLog && link.status === "active" ? (
                recording === link.id ? (
                  <RecordForm
                    link={link}
                    onCancel={() => setRecording(null)}
                    onDone={async () => {
                      setRecording(null);
                      await refresh();
                    }}
                  />
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-auto self-start"
                    aria-label={`Record a change on ${link.name}`}
                    onClick={() => setRecording(link.id)}
                  >
                    Record by hand
                  </Button>
                )
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
      {importing ? (
        <ImportDialog
          title="Import internet links"
          description="Matched on Title: a link that exists is updated, and a blank cell leaves what is stored. Only rows for the company you are working in are taken."
          onClose={() => setImporting(false)}
          downloadTemplate={downloadLinkTemplate}
          runImport={importLinks}
          onImported={refresh}
        />
      ) : null}
    </div>
  );
}

interface Recorded {
  /** `missed` is an outage nobody recorded at the time, entered whole. */
  what: "up" | "down" | "missed";
  at: string;
  until: string;
  message: string;
}

function RecordForm({
  link,
  onDone,
  onCancel,
}: {
  link: IspLink;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const form = useForm<Recorded, RecordSignal>({
    schema: recordSignalSchema,
    initial: {
      what: link.state === "down" ? "up" : "down",
      at: toLocalInput(),
      until: "",
      message: "",
    },
    toPayload: (v) => ({
      state: v.what === "up" ? "up" : "down",
      at: fromLocalInput(v.at) ?? "",
      until: v.what === "missed" ? (fromLocalInput(v.until) ?? "") : null,
      message: v.message || null,
    }),
    submit: (input) => recordSignal(link.id, input),
    onSuccess: onDone,
  });
  const missed = form.values.what === "missed";
  return (
    <form {...form.formProps} className="space-y-3 border-t border-border pt-3">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <Field label="What happened" error={form.errorFor("state")}>
        {(props) => (
          <Select {...props} {...form.register("what")}>
            <option value="down">It went down</option>
            <option value="up">It came back</option>
            <option value="missed">An outage that is over</option>
          </Select>
        )}
      </Field>
      <Field label={missed ? "Went down" : "When"} required error={form.errorFor("at")}>
        {(props) => <Input {...props} {...form.register("at")} type="datetime-local" />}
      </Field>
      {missed ? (
        <Field label="Came back" required error={form.errorFor("until")}>
          {(props) => <Input {...props} {...form.register("until")} type="datetime-local" />}
        </Field>
      ) : null}
      <Field label="Note" error={form.errorFor("message")}>
        {(props) => <Input {...props} {...form.register("message")} />}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Record
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
