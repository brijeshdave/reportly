// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every outage in a span, and the drawer where its SR and cause are written down.
import {
  ISP_CAUSES,
  ISP_CAUSE_LABELS,
  type IspOutage,
  PERMISSIONS,
  type UpdateOutage,
  formatDateTime,
  formatDurationMinutes,
  updateOutageSchema,
} from "@reportly/shared";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useState } from "react";

import { AttachmentsPanel } from "@/components/attachments-panel.js";
import { usePermission } from "@/components/can.js";
import { DetailDrawer } from "@/components/detail-drawer.js";
import { SpanFilter, useSpan } from "@/components/span-filter.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fromLocalInput, toLocalInput } from "@/lib/local-input.js";
import { fetchOutages, updateOutage } from "@/services/isp.js";

const lasted = (o: IspOutage) =>
  o.minutes < 1 ? "Under a minute" : formatDurationMinutes(o.minutes);

function SrBadge({ outage }: { outage: IspOutage }) {
  if (outage.srStatus === "raised") {
    return <Badge tone="info">{outage.srNumber ? `SR ${outage.srNumber}` : "SR raised"}</Badge>;
  }
  if (outage.srStatus === "not-needed") return <Badge>SR not needed</Badge>;
  return <Badge tone="warning">No SR</Badge>;
}

export function OutagesTab() {
  const span = useSpan();
  const { from, to, locationId } = span;
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const outages = useQuery({
    queryKey: ["isp", "outages", from, to, locationId],
    queryFn: () => fetchOutages({ from, to, locationId: locationId || undefined }),
    enabled: span.usable,
    placeholderData: keepPreviousData,
  });
  const rows = (outages.data ?? []).filter((o) => !onlyOpen || o.srStatus === null);
  const open = outages.data?.find((o) => o.id === openId);

  return (
    <div className="flex flex-col gap-4 pt-6">
      <SpanFilter span={span} busy={outages.isFetching} />
      <label className="flex items-center gap-1.5 self-start text-sm">
        <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
        Only those with nothing said about an SR
      </label>
      {outages.error ? <ErrorAlert error={outages.error} /> : null}
      {outages.data && rows.length === 0 ? (
        <EmptyState icon={CircleCheck} title="No outages here" />
      ) : null}
      {rows.length > 0 ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                {["Link", "Went down", "Came back", "Lasted", "Cause", "SR"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-2">
                    <button
                      type="button"
                      className="text-left font-medium hover:underline"
                      aria-label={`Open the outage of ${o.linkName} at ${formatDateTime(o.startedAt)}`}
                      onClick={() => setOpenId(o.id)}
                    >
                      {o.linkName}
                    </button>
                    <div className="text-xs text-muted-foreground">
                      {[o.provider, o.locationName].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{formatDateTime(o.startedAt)}</td>
                  <td className="whitespace-nowrap px-4 py-2">
                    {o.endedAt ? (
                      formatDateTime(o.endedAt)
                    ) : (
                      <Badge tone="danger">Still down</Badge>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{lasted(o)}</td>
                  <td className="px-4 py-2">{o.cause ? ISP_CAUSE_LABELS[o.cause] : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-2">
                    <SrBadge outage={o} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
      {open ? <OutageDrawer key={open.id} outage={open} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

type Values = Record<
  | "cause"
  | "srStatus"
  | "srNumber"
  | "srRaisedAt"
  | "providerContact"
  | "providerResponse"
  | "resolution"
  | "remarks",
  string
>;

function OutageDrawer({ outage, onClose }: { outage: IspOutage; onClose: () => void }) {
  const queryClient = useQueryClient();
  const canLog = usePermission(PERMISSIONS.ISP_LOG);
  const canRead = usePermission(PERMISSIONS.ATTACHMENTS_READ);
  const canWrite = usePermission(PERMISSIONS.ATTACHMENTS_WRITE);
  const form = useForm<Values, UpdateOutage>({
    schema: updateOutageSchema,
    initial: {
      cause: outage.cause ?? "",
      srStatus: outage.srStatus ?? "",
      srNumber: outage.srNumber ?? "",
      srRaisedAt: toLocalInput(outage.srRaisedAt),
      providerContact: outage.providerContact ?? "",
      providerResponse: outage.providerResponse ?? "",
      resolution: outage.resolution ?? "",
      remarks: outage.remarks ?? "",
    },
    toPayload: (v) => {
      const raised = v.srStatus === "raised";
      return {
        cause: v.cause || null,
        srStatus: v.srStatus || null,
        srNumber: raised ? v.srNumber || null : null,
        srRaisedAt: raised ? fromLocalInput(v.srRaisedAt) : null,
        providerContact: v.providerContact || null,
        providerResponse: v.providerResponse || null,
        resolution: v.resolution || null,
        remarks: v.remarks || null,
      };
    },
    submit: (input) => updateOutage(outage.id, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["isp"] });
      onClose();
    },
  });
  return (
    <DetailDrawer
      label={`Outage of ${outage.linkName}`}
      onClose={onClose}
      header={
        <div>
          <h2 className="font-semibold">{outage.linkName}</h2>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(outage.startedAt)} ·{" "}
            {outage.endedAt ? lasted(outage) : `Still down, ${lasted(outage).toLowerCase()}`}
          </p>
        </div>
      }
    >
      <form {...form.formProps} className="p-5">
        <fieldset disabled={!canLog} className="space-y-4">
          {form.formError ? <ErrorAlert error={form.formError} /> : null}
          <Field label="Service request" error={form.errorFor("srStatus")}>
            {(props) => (
              <Select {...props} {...form.register("srStatus")}>
                <option value="">Nothing said yet</option>
                <option value="raised">Raised with the provider</option>
                <option value="not-needed">Not needed</option>
              </Select>
            )}
          </Field>
          {form.values.srStatus === "raised" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="SR number" error={form.errorFor("srNumber")}>
                {(props) => <Input {...props} {...form.register("srNumber")} />}
              </Field>
              <Field label="Raised at" required error={form.errorFor("srRaisedAt")}>
                {(props) => (
                  <Input {...props} {...form.register("srRaisedAt")} type="datetime-local" />
                )}
              </Field>
            </div>
          ) : null}
          {outage.srRaisedByName ? (
            <p className="text-xs text-muted-foreground">Raised by {outage.srRaisedByName}</p>
          ) : null}
          <Field label="Cause" error={form.errorFor("cause")}>
            {(props) => (
              <Select {...props} {...form.register("cause")}>
                <option value="">Not known yet</option>
                {ISP_CAUSES.map((cause) => (
                  <option key={cause} value={cause}>
                    {ISP_CAUSE_LABELS[cause]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Who you spoke to" error={form.errorFor("providerContact")}>
            {(props) => <Input {...props} {...form.register("providerContact")} />}
          </Field>
          <Field label="What the provider said" error={form.errorFor("providerResponse")}>
            {(props) => <Textarea {...props} {...form.register("providerResponse")} rows={2} />}
          </Field>
          <Field label="What fixed it" error={form.errorFor("resolution")}>
            {(props) => <Textarea {...props} {...form.register("resolution")} rows={2} />}
          </Field>
          <Field label="Remarks" error={form.errorFor("remarks")}>
            {(props) => <Textarea {...props} {...form.register("remarks")} rows={2} />}
          </Field>
          {canLog ? (
            <Button type="submit" disabled={form.submitting}>
              {form.submitting ? <Spinner /> : null}
              Save
            </Button>
          ) : null}
        </fieldset>
      </form>
      {canRead ? (
        <div className="border-t border-border p-5">
          <AttachmentsPanel
            ownerType="isp-outage"
            ownerId={outage.id}
            canWrite={canWrite && canLog}
            locked={false}
          />
        </div>
      ) : null}
    </DetailDrawer>
  );
}
