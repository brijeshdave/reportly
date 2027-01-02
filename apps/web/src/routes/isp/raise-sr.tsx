// Author: Brijesh Dave <https://github.com/brijeshdave>
// Writing down a request raised with a provider, and which outages it is about.
import {
  type IspOutage,
  type IspSrDetail,
  type RaiseSr as RaiseSrInput,
  formatDateTime,
  formatSeconds,
  raiseSrSchema,
} from "@reportly/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { DetailDrawer } from "@/components/detail-drawer.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { fromLocalInput, toLocalInput } from "@/lib/local-input.js";
import { useIspRefresh, useLinks } from "@/routes/isp/use-isp.js";
import { fetchOutagesWithoutSr, raiseSr } from "@/services/isp.js";

interface Values {
  linkId: string;
  number: string;
  raisedAt: string;
  contact: string;
  note: string;
  outageIds: string[];
}

export function RaiseSr({ outage, onClose }: { outage?: IspOutage; onClose: () => void }) {
  const navigate = useNavigate();
  const refresh = useIspRefresh();
  const links = useLinks().data ?? [];
  const form = useForm<Values, RaiseSrInput>({
    schema: raiseSrSchema,
    initial: {
      linkId: outage?.linkId ?? "",
      number: "",
      raisedAt: toLocalInput(),
      contact: "",
      note: "",
      outageIds: outage ? [outage.id] : [],
    },
    toPayload: (v) => ({
      ...v,
      number: v.number || null,
      contact: v.contact || null,
      note: v.note || null,
      raisedAt: fromLocalInput(v.raisedAt) ?? "",
    }),
    submit: raiseSr,
    onSuccess: async (made) => {
      await refresh();
      await navigate({ to: "/isp/requests/$srId", params: { srId: (made as IspSrDetail).id } });
    },
  });
  const { linkId, outageIds } = form.values;
  const recent = useQuery({
    queryKey: ["isp", "without-sr", linkId],
    queryFn: () => fetchOutagesWithoutSr(linkId),
    enabled: linkId !== "",
  });
  const listed = recent.data ?? [];
  const offered = outage && !listed.some((o) => o.id === outage.id) ? [outage, ...listed] : listed;
  const toggle = (id: string, on: boolean) =>
    form.set("outageIds", on ? [...outageIds, id] : outageIds.filter((other) => other !== id));

  return (
    <DetailDrawer
      label="Raise SR"
      onClose={onClose}
      header={
        <div>
          <h2 className="font-semibold">Raise SR</h2>
          <p className="text-xs text-muted-foreground">
            {outage ? `${outage.linkName} · ${outage.provider}` : "A request or support case"}
          </p>
        </div>
      }
    >
      <form {...form.formProps} className="space-y-4 p-5">
        {form.formError ? <ErrorAlert error={form.formError} /> : null}
        {outage ? null : (
          <Field label="Link" required error={form.errorFor("linkId")}>
            {(props) => (
              <Select
                {...props}
                {...form.register("linkId")}
                onChange={(e) => {
                  form.set("linkId", e.target.value);
                  form.set("outageIds", []);
                }}
              >
                <option value="">Choose a link</option>
                {links
                  .filter((l) => l.status === "active")
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {`${l.name} — ${l.provider}`}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        )}
        <Field
          label="SR or case number"
          hint="Leave it empty if they have not given one yet, and add it later."
          error={form.errorFor("number")}
        >
          {(props) => <Input {...props} {...form.register("number")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Raised at" required error={form.errorFor("raisedAt")}>
            {(props) => <Input {...props} {...form.register("raisedAt")} type="datetime-local" />}
          </Field>
          <Field label="Who you spoke to" error={form.errorFor("contact")}>
            {(props) => <Input {...props} {...form.register("contact")} />}
          </Field>
        </div>
        <Field label="What was said" error={form.errorFor("note")}>
          {(props) => <Textarea {...props} {...form.register("note")} rows={3} />}
        </Field>
        {offered.length > 0 ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Outages it is about</legend>
            {offered.map((o) => (
              <label key={o.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={outageIds.includes(o.id)}
                  onChange={(e) => toggle(o.id, e.target.checked)}
                />
                {formatDateTime(o.startedAt)}
                <span className="text-muted-foreground">
                  {o.endedAt ? formatSeconds(o.seconds) : "Still down"}
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <Button type="submit" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          Save SR
        </Button>
      </form>
    </DetailDrawer>
  );
}
