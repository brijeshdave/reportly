// Author: Brijesh Dave <https://github.com/brijeshdave>
// One outage: whether it is dealt with, the request it is part of, and its cause.
import {
  ISP_CAUSES,
  ISP_CAUSE_LABELS,
  type IspOutage,
  PERMISSIONS,
  type UpdateOutage,
  formatDateTime,
  formatSeconds,
  srName,
  updateOutageSchema,
} from "@reportly/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PhoneCall } from "lucide-react";

import { AttachmentsPanel } from "@/components/attachments-panel.js";
import { usePermission } from "@/components/can.js";
import { DetailDrawer } from "@/components/detail-drawer.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { ResolvedBadge, SrBadge } from "@/routes/isp/outage-badges.js";
import { useIspRefresh } from "@/routes/isp/use-isp.js";
import { fetchOpenSrs, fetchOutage, setOutageResolved, updateOutage } from "@/services/isp.js";

interface Props {
  row: IspOutage;
  onClose: () => void;
  onRaise: (outage: IspOutage) => void;
}

export function OutageDrawer({ row, onClose, onRaise }: Props) {
  const outage = useQuery({
    queryKey: ["isp", "outage", row.id],
    queryFn: () => fetchOutage(row.id),
    initialData: row,
  }).data;
  const canLog = usePermission(PERMISSIONS.ISP_LOG);
  const canRead = usePermission(PERMISSIONS.ATTACHMENTS_READ);
  const canWrite = usePermission(PERMISSIONS.ATTACHMENTS_WRITE);
  return (
    <DetailDrawer
      label={`Outage of ${outage.linkName}`}
      onClose={onClose}
      header={
        <div>
          <h2 className="font-semibold">{outage.linkName}</h2>
          <p className="text-xs text-muted-foreground">
            {[
              outage.provider,
              outage.locationName,
              outage.circuitId && `Circuit ${outage.circuitId}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(outage.startedAt)} ·{" "}
            {outage.endedAt
              ? formatSeconds(outage.seconds)
              : `Still down, ${formatSeconds(outage.seconds)}`}
          </p>
        </div>
      }
    >
      <div className="space-y-6 p-5">
        <Resolution outage={outage} canLog={canLog} />
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Service request</h3>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <SrBadge outage={outage} />
            {outage.srId ? (
              <Link
                to="/isp/requests/$srId"
                params={{ srId: outage.srId }}
                className="font-medium text-primary hover:underline"
              >
                Open it to add updates
              </Link>
            ) : canLog ? (
              <Button size="sm" onClick={() => onRaise(outage)}>
                <PhoneCall className="h-4 w-4" aria-hidden />
                Raise SR
              </Button>
            ) : null}
          </div>
        </section>
        {/* A new request or a changed cause is a different form, not one being typed in. */}
        <Details key={`${outage.srId}|${outage.srState}`} outage={outage} canLog={canLog} />
      </div>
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

function Resolution({ outage, canLog }: { outage: IspOutage; canLog: boolean }) {
  const refresh = useIspRefresh();
  const change = useMutation({
    mutationFn: (resolved: boolean) => setOutageResolved(outage.id, resolved),
    onSuccess: refresh,
  });
  const resolved = outage.state === "auto" || outage.state === "manual";
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Resolved</h3>
      {change.error ? <ErrorAlert error={change.error} /> : null}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <ResolvedBadge outage={outage} />
        {outage.resolvedAt ? (
          <span className="text-xs text-muted-foreground">
            {[outage.resolvedByName, formatDateTime(outage.resolvedAt)].filter(Boolean).join(", ")}
          </span>
        ) : null}
        {canLog && outage.state !== "down" ? (
          <Button
            size="sm"
            variant={resolved ? "secondary" : "primary"}
            disabled={change.isPending}
            onClick={() => change.mutate(!resolved)}
          >
            {resolved ? "Reopen" : "Mark as resolved"}
          </Button>
        ) : null}
      </div>
      {outage.state === "down" ? (
        <p className="text-xs text-muted-foreground">It can be resolved once the link is back.</p>
      ) : null}
    </section>
  );
}

const NOT_NEEDED = "not-needed";

function Details({ outage, canLog }: { outage: IspOutage; canLog: boolean }) {
  const refresh = useIspRefresh();
  const openSrs = useQuery({
    queryKey: ["isp", "open-srs", outage.linkId],
    queryFn: () => fetchOpenSrs(outage.linkId),
  });
  const others = (openSrs.data ?? []).filter((sr) => sr.id !== outage.srId);
  const form = useForm<Record<"srId" | "cause" | "resolution" | "remarks", string>, UpdateOutage>({
    schema: updateOutageSchema,
    initial: {
      srId: outage.srId ?? (outage.srState === NOT_NEEDED ? NOT_NEEDED : ""),
      cause: outage.cause ?? "",
      resolution: outage.resolution ?? "",
      remarks: outage.remarks ?? "",
    },
    toPayload: (v) => ({
      srId: v.srId && v.srId !== NOT_NEEDED ? v.srId : null,
      srNotNeeded: v.srId === NOT_NEEDED,
      cause: v.cause || null,
      resolution: v.resolution || null,
      remarks: v.remarks || null,
    }),
    submit: (input) => updateOutage(outage.id, input),
    onSuccess: refresh,
  });
  return (
    <form {...form.formProps}>
      <fieldset disabled={!canLog} className="space-y-4">
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        <Field
          label="Part of which SR"
          hint="Choose one already open for this link, or say none is needed."
          error={form.errorFor("srId")}
        >
          {(props) => (
            <Select {...props} {...form.register("srId")}>
              <option value="">None yet</option>
              <option value={NOT_NEEDED}>Not needed</option>
              {outage.srId ? <option value={outage.srId}>{srName(outage.srNumber)}</option> : null}
              {others.map((sr) => (
                <option key={sr.id} value={sr.id}>
                  {`${srName(sr.number)}, raised ${formatDateTime(sr.raisedAt)}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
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
  );
}
