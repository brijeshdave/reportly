// Author: Brijesh Dave <https://github.com/brijeshdave>
// One service request: its details, everything added to it, and the outages it covers.
import {
  type AddSrUpdate,
  type EditSr,
  type IspSrDetail,
  PERMISSIONS,
  SR_UPDATE_LABELS,
  type SrAction,
  addSrUpdateSchema,
  editSrSchema,
  formatDateTime,
  formatSeconds,
  srName,
} from "@reportly/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { AttachmentsPanel } from "@/components/attachments-panel.js";
import { usePermission } from "@/components/can.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fromLocalInput, toLocalInput } from "@/lib/local-input.js";
import { ResolvedBadge, SrStatusBadge } from "@/routes/isp/outage-badges.js";
import { useIspRefresh } from "@/routes/isp/use-isp.js";
import { addSrUpdate, editSr, fetchSr } from "@/services/isp.js";

export function IspSrPage({ srId }: { srId: string }) {
  const stored = useQuery({ queryKey: ["isp", "sr", srId], queryFn: () => fetchSr(srId) });
  const canLog = usePermission(PERMISSIONS.ISP_LOG);
  const canRead = usePermission(PERMISSIONS.ATTACHMENTS_READ);
  const canWrite = usePermission(PERMISSIONS.ATTACHMENTS_WRITE);
  const sr = stored.data;
  if (!sr) return stored.error ? <ErrorAlert error={stored.error} /> : <Spinner />;
  return (
    <>
      <Link to="/isp/requests" className="text-sm text-muted-foreground hover:underline">
        ← All service requests
      </Link>
      <PageHeader
        title={srName(sr.number)}
        description={`${sr.linkName} · ${sr.provider}`}
        actions={<SrStatusBadge status={sr.status} />}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
        <Card className="p-5">
          <h2 className="text-sm font-semibold">History</h2>
          <ol className="mt-4 space-y-4">
            {sr.history.map((u) => (
              <li key={u.id} className="border-l-2 border-border pl-4">
                <p className="text-sm font-medium">{SR_UPDATE_LABELS[u.kind]}</p>
                <p className="text-xs text-muted-foreground">
                  {[u.byName, formatDateTime(u.at), u.contact && `Spoke to ${u.contact}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {u.body ? <p className="mt-1 whitespace-pre-wrap text-sm">{u.body}</p> : null}
              </li>
            ))}
          </ol>
          {canLog ? <UpdateForm key={sr.history.length} sr={sr} /> : null}
        </Card>
        <div className="space-y-6">
          <Details sr={sr} canLog={canLog} />
          <Outages sr={sr} />
          {canRead ? (
            <AttachmentsPanel
              ownerType="isp-sr"
              ownerId={sr.id}
              canWrite={canWrite && canLog}
              locked={false}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

function UpdateForm({ sr }: { sr: IspSrDetail }) {
  const refresh = useIspRefresh();
  const waiting = sr.outageList.filter((o) => o.state === "open").length;
  const form = useForm<
    { action: SrAction; body: string; contact: string; resolveOutages: boolean },
    AddSrUpdate
  >({
    schema: addSrUpdateSchema,
    initial: { action: "update", body: "", contact: "", resolveOutages: waiting > 0 },
    toPayload: (v) => ({
      ...v,
      body: v.body || null,
      contact: v.contact || null,
      resolveOutages: v.action === "close" && v.resolveOutages,
    }),
    submit: (input) => addSrUpdate(sr.id, input),
    onSuccess: refresh,
  });
  const button = (action: SrAction, label: string) => (
    <Button
      type="submit"
      variant={action === "update" ? "primary" : "secondary"}
      disabled={form.submitting}
      onClick={() => form.set("action", action)}
    >
      {label}
    </Button>
  );
  const open = sr.status === "open";
  return (
    <form {...form.formProps} className="mt-6 space-y-4 border-t border-border pt-5">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <Field label="What happened" error={form.errorFor("body")}>
        {(props) => <Textarea {...props} {...form.register("body")} rows={3} />}
      </Field>
      <Field label="Who you spoke to" error={form.errorFor("contact")}>
        {(props) => <Input {...props} {...form.register("contact")} />}
      </Field>
      {open && waiting > 0 ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.values.resolveOutages}
            onChange={(e) => form.set("resolveOutages", e.target.checked)}
          />
          When closing, also resolve {waiting === 1 ? "its outage" : `its ${waiting} outages`}
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {button("update", "Add update")}
        {open ? button("close", "Close SR") : button("reopen", "Reopen SR")}
      </div>
    </form>
  );
}

function Details({ sr, canLog }: { sr: IspSrDetail; canLog: boolean }) {
  const [editing, setEditing] = useState(false);
  const facts: [string, React.ReactNode][] = [
    [
      "Link",
      <Link
        key="link"
        to="/isp/links/$linkId"
        params={{ linkId: sr.linkId }}
        className="text-primary hover:underline"
      >
        {sr.linkName}
      </Link>,
    ],
    ["Provider", sr.provider],
    ["Site", sr.locationName],
    ["Circuit ID", sr.circuitId],
    ["Spoke to", sr.contact],
    ["Raised", [formatDateTime(sr.raisedAt), sr.raisedByName].filter(Boolean).join(", ")],
    [
      "Closed",
      sr.closedAt && [formatDateTime(sr.closedAt), sr.closedByName].filter(Boolean).join(", "),
    ],
  ];
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Details</h2>
        {canLog && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            {sr.number ? "Edit" : "Add the number"}
          </Button>
        ) : null}
      </div>
      {editing ? (
        <EditForm sr={sr} onDone={() => setEditing(false)} />
      ) : (
        <dl className="mt-3 space-y-2 text-sm">
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right">{value}</dd>
              </div>
            ))}
        </dl>
      )}
    </Card>
  );
}

function EditForm({ sr, onDone }: { sr: IspSrDetail; onDone: () => void }) {
  const refresh = useIspRefresh();
  const form = useForm<Record<keyof EditSr, string>, EditSr>({
    schema: editSrSchema,
    initial: {
      number: sr.number ?? "",
      contact: sr.contact ?? "",
      raisedAt: toLocalInput(sr.raisedAt),
    },
    toPayload: (v) => ({
      number: v.number || null,
      contact: v.contact || null,
      // The box holds no seconds, so leaving it alone must not read as a correction.
      raisedAt:
        v.raisedAt === toLocalInput(sr.raisedAt) ? sr.raisedAt : (fromLocalInput(v.raisedAt) ?? ""),
    }),
    submit: (input) => editSr(sr.id, input),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  return (
    <form {...form.formProps} className="mt-3 space-y-4">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <Field label="SR or case number" error={form.errorFor("number")}>
        {(props) => <Input {...props} {...form.register("number")} />}
      </Field>
      <Field label="Raised at" required error={form.errorFor("raisedAt")}>
        {(props) => <Input {...props} {...form.register("raisedAt")} type="datetime-local" />}
      </Field>
      <Field label="Main contact" error={form.errorFor("contact")}>
        {(props) => <Input {...props} {...form.register("contact")} />}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={form.submitting}>
          Save
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Outages({ sr }: { sr: IspSrDetail }) {
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold">Outages it covers</h2>
      {sr.outageList.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          None yet. Open an outage to make it part of this SR.
        </p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {sr.outageList.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3">
              <span>
                {formatDateTime(o.startedAt)}
                <span className="block text-xs text-muted-foreground">
                  {formatSeconds(o.seconds)}
                </span>
              </span>
              <ResolvedBadge outage={o} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
