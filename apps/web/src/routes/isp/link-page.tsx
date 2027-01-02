// Author: Brijesh Dave <https://github.com/brijeshdave>
// One link: its details, its login, its webhook, and what it has done.
import {
  ISP_DETAIL_FIELDS,
  type IspCredentials,
  type IspDetailKey,
  type IspLink,
  type IspLinkInput,
  PERMISSIONS,
  formatDateTime,
  saveIspLinkSchema,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Select, Spinner, Textarea } from "@/components/ui/form.js";
import { Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { StateBadge } from "@/routes/isp/state-badge.js";
import { WebhookCard } from "@/routes/isp/webhook-card.js";
import {
  createLink,
  fetchCredentials,
  fetchEvents,
  fetchLinks,
  fetchSharedWebhookNames,
  updateLink,
} from "@/services/isp.js";
import { fetchLocations } from "@/services/locations.js";

export function IspLinkPage({ linkId }: { linkId: string }) {
  const isNew = linkId === "new";
  const links = useQuery({ queryKey: ["isp", "links"], queryFn: fetchLinks });
  const canManage = usePermission(PERMISSIONS.ISP_MANAGE);
  const canHook = usePermission(PERMISSIONS.ISP_WEBHOOKS);
  const link = links.data?.find((l) => l.id === linkId);
  if (links.error) return <ErrorAlert error={links.error} />;
  if (!links.data) return <Spinner />;
  if (!isNew && !link) {
    return (
      <Alert tone="warning">
        This link is not here.{" "}
        <Link to="/isp" className="underline">
          Back to the links
        </Link>
      </Alert>
    );
  }
  return (
    <>
      <PageHeader
        title={link?.name ?? "Add a link"}
        description={link ? link.provider : "Only a name and a provider are needed to start."}
        actions={link?.status === "active" ? <StateBadge state={link.state} /> : undefined}
      />
      <Link to="/isp" className="text-sm font-medium text-primary hover:underline">
        ← All links
      </Link>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[2fr_1fr]">
        <LinkForm link={link} readOnly={!canManage} />
        {link ? (
          <div className="flex flex-col gap-4">
            <StoredCredentials link={link} />
            {canHook && link.status === "active" ? <WebhookCard link={link} /> : null}
            <History linkId={link.id} />
          </div>
        ) : null}
      </div>
    </>
  );
}

const MAIN_WORDS = ["linkType", "connectionCode", "serviceId", "circuitId", "accountId"] as const;
const WORD_LABELS: Record<(typeof MAIN_WORDS)[number], string> = {
  linkType: "Kind of link",
  connectionCode: "Connection code",
  serviceId: "Service ID",
  circuitId: "Circuit ID",
  accountId: "Account ID",
};
const NUMBERS = ["bandwidthMbps", "slaPercent", "monthlyCost"] as const;
const SECRETS = ["pppoeUser", "pppoePassword", "notes"] as const;

type Values = Record<
  | "name"
  | "provider"
  | "locationId"
  | "status"
  | "priority"
  | "planExpiry"
  | "monitorId"
  | "sharedWebhookId"
  | (typeof MAIN_WORDS)[number]
  | (typeof NUMBERS)[number]
  | (typeof SECRETS)[number]
  | IspDetailKey,
  string
>;

const pick = <K extends string>(keys: readonly K[], from: Record<K, string>) =>
  Object.fromEntries(keys.map((k) => [k, from[k].trim() || null]));

function LinkForm({ link, readOnly }: { link?: IspLink; readOnly: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const locations = useQuery({ queryKey: ["locations"], queryFn: fetchLocations });
  const hooks = useQuery({
    queryKey: ["isp", "shared-webhooks", "names"],
    queryFn: fetchSharedWebhookNames,
    enabled: !readOnly,
  });
  const text = (value: string | number | null | undefined) => String(value ?? "");
  const form = useForm<Values, IspLinkInput>({
    schema: saveIspLinkSchema,
    initial: {
      name: text(link?.name),
      provider: text(link?.provider),
      locationId: text(link?.locationId),
      status: link?.status ?? "active",
      priority: text(link?.priority),
      planExpiry: text(link?.planExpiry),
      monitorId: text(link?.monitorId),
      sharedWebhookId: text(link?.sharedWebhookId),
      ...(Object.fromEntries(
        [...MAIN_WORDS, ...NUMBERS].map((k) => [k, text(link?.[k])]),
      ) as Record<(typeof MAIN_WORDS)[number] | (typeof NUMBERS)[number], string>),
      ...(Object.fromEntries(
        ISP_DETAIL_FIELDS.map((f) => [f.key, text(link?.details[f.key])]),
      ) as Record<IspDetailKey, string>),
      pppoeUser: "",
      pppoePassword: "",
      notes: "",
    },
    toPayload: (v) => ({
      name: v.name,
      provider: v.provider,
      status: v.status,
      ...pick(
        [...MAIN_WORDS, "locationId", "priority", "planExpiry", "monitorId", "sharedWebhookId"],
        v,
      ),
      ...Object.fromEntries(NUMBERS.map((k) => [k, v[k].trim() === "" ? null : Number(v[k])])),
      details: Object.fromEntries(
        ISP_DETAIL_FIELDS.flatMap((f) => (v[f.key].trim() ? [[f.key, v[f.key]]] : [])),
      ),
      // Empty means leave alone, so an unseen password is not wiped by saving the rest.
      credentials: Object.fromEntries(SECRETS.flatMap((k) => (v[k] ? [[k, v[k]]] : []))),
    }),
    // A detail or a login field is named by its own key.
    fieldName: (key) => key.split(".").at(-1)!,
    submit: (input) => (link ? updateLink(link.id, input) : createLink(input)),
    onSuccess: async (result) => {
      form.set("pppoeUser", "");
      form.set("pppoePassword", "");
      form.set("notes", "");
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ["isp"] });
      if (!link) {
        await navigate({
          to: "/isp/links/$linkId",
          params: { linkId: (result as IspLink).id },
          replace: true,
        });
      }
    },
  });

  const box = (key: keyof Values, label: string, props: object = {}, required = false) => (
    <Field key={key} label={label} required={required} error={form.errorFor(key)}>
      {(aria) => <Input {...aria} {...form.register(key)} {...props} />}
    </Field>
  );

  return (
    <Card className="p-6">
      <form {...form.formProps} className="space-y-6">
        <fieldset disabled={readOnly} className="space-y-6">
          {form.formError ? <ErrorAlert error={form.formError} /> : null}
          {saved && !form.submitting ? <Alert tone="success">Saved.</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            {box("name", "Name", { placeholder: "Head office fibre" }, true)}
            {box("provider", "Provider", {}, true)}
            <Field label="Site" error={form.errorFor("locationId")}>
              {(aria) => (
                <Select {...aria} {...form.register("locationId")}>
                  <option value="">No site</option>
                  {(locations.data ?? []).map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Used as" error={form.errorFor("priority")}>
              {(aria) => (
                <Select {...aria} {...form.register("priority")}>
                  <option value="">Not said</option>
                  <option value="primary">Primary</option>
                  <option value="backup">Backup</option>
                </Select>
              )}
            </Field>
            {box("bandwidthMbps", "Speed in Mbps", { inputMode: "decimal" })}
            {MAIN_WORDS.map((key) => box(key, WORD_LABELS[key]))}
            {box("planExpiry", "Plan expires", { type: "date" })}
            {box("monthlyCost", "Monthly cost", { inputMode: "decimal" })}
            <Field
              label="Promised uptime %"
              hint="The SLA report compares each month with this."
              error={form.errorFor("slaPercent")}
            >
              {(aria) => <Input {...aria} {...form.register("slaPercent")} inputMode="decimal" />}
            </Field>
            {hooks.data?.length ? (
              <Field
                label="Watched by"
                hint="The shared webhook that reports on this link."
                error={form.errorFor("sharedWebhookId")}
              >
                {(aria) => (
                  <Select {...aria} {...form.register("sharedWebhookId")}>
                    <option value="">Only its own webhooks</option>
                    {hooks.data.map((hook) => (
                      <option key={hook.id} value={hook.id}>
                        {hook.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            <Field
              label="Monitor ID"
              hint="Its number in your monitoring tool. A message about another one is refused."
              error={form.errorFor("monitorId")}
            >
              {(aria) => <Input {...aria} {...form.register("monitorId")} />}
            </Field>
            {link ? (
              <Field
                label="Status"
                hint="Discontinuing ends its webhooks. Its history stays."
                error={form.errorFor("status")}
              >
                {(aria) => (
                  <Select {...aria} {...form.register("status")}>
                    <option value="active">Active</option>
                    <option value="discontinued">Discontinued</option>
                  </Select>
                )}
              </Field>
            ) : null}
          </div>
          {(["Addresses", "Account", "Support"] as const).map((group) => (
            <details key={group} className="rounded-xl border border-border p-4">
              <summary className="cursor-pointer text-sm font-semibold">{group}</summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {ISP_DETAIL_FIELDS.filter((f) => f.group === group).map((f) => box(f.key, f.label))}
              </div>
            </details>
          ))}
          {readOnly ? null : (
            <details className="rounded-xl border border-border p-4" open={!link}>
              <summary className="cursor-pointer text-sm font-semibold">Login and notes</summary>
              <p className="mt-2 text-xs text-muted-foreground">
                Kept encrypted. {link ? "Leave a box empty to keep what is stored." : ""}
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {box("pppoeUser", "PPPoE user", { autoComplete: "off" })}
                {box("pppoePassword", "PPPoE password", {
                  type: "password",
                  autoComplete: "new-password",
                })}
                <div className="sm:col-span-2">
                  <Field label="Notes" error={form.errorFor("notes")}>
                    {(aria) => <Textarea {...aria} {...form.register("notes")} rows={3} />}
                  </Field>
                </div>
              </div>
            </details>
          )}
        </fieldset>
        {readOnly ? null : (
          <Button type="submit" disabled={form.submitting}>
            {form.submitting ? <Spinner /> : null}
            {link ? "Save link" : "Add link"}
          </Button>
        )}
      </form>
    </Card>
  );
}

const SECRET_LABELS: Record<keyof IspCredentials, string> = {
  pppoeUser: "PPPoE user",
  pppoePassword: "PPPoE password",
  notes: "Notes",
};

function StoredCredentials({ link }: { link: IspLink }) {
  const canSee = usePermission(PERMISSIONS.ISP_SECRETS);
  // Held here, not in the query cache: gone as soon as it is hidden or left.
  const [shown, setShown] = useState<IspCredentials | null>(null);
  const load = useMutation({ mutationFn: () => fetchCredentials(link.id), onSuccess: setShown });
  if (!canSee || !link.hasCredentials) return null;
  return (
    <Card className="space-y-3 p-6">
      <h2 className="text-sm font-semibold">Login and notes</h2>
      {load.error ? <ErrorAlert error={load.error} /> : null}
      {shown ? (
        <dl className="space-y-2 text-sm">
          {SECRETS.filter((k) => shown[k]).map((k) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{SECRET_LABELS[k]}</dt>
              <dd className="whitespace-pre-wrap break-words font-mono">{shown[k]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">Each look is written to the audit log.</p>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={load.isPending}
        onClick={() => (shown ? setShown(null) : load.mutate())}
      >
        {shown ? "Hide" : "Show"}
      </Button>
    </Card>
  );
}

const SAID = { up: "Came up", down: "Went down", unknown: "Stopped being watched" };

function History({ linkId }: { linkId: string }) {
  const events = useQuery({
    queryKey: ["isp", "events", linkId],
    queryFn: () => fetchEvents(linkId),
  });
  return (
    <Card className="space-y-3 p-6">
      <h2 className="text-sm font-semibold">History</h2>
      {events.error ? <ErrorAlert error={events.error} /> : null}
      {events.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing yet.</p>
      ) : null}
      <ul className="max-h-96 space-y-3 overflow-y-auto text-sm">
        {(events.data ?? []).map((e) => (
          <li key={e.id}>
            <span className="font-medium">{SAID[e.state]}</span>{" "}
            <span className="text-muted-foreground">{formatDateTime(e.at)}</span>
            <div className="text-xs text-muted-foreground">
              {[
                e.source === "webhook"
                  ? `By ${e.webhookName ?? "the webhook"}`
                  : `By ${e.recordedByName ?? "somebody since removed"}`,
                e.repeats > 0 ? `said ${e.repeats + 1} times` : null,
                e.message,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
