// Author: Brijesh Dave <https://github.com/brijeshdave>
// Webhooks that serve many links, one for each monitoring tool, and the monitors still to
// be given a link.
import {
  type IspSharedWebhook,
  type IspWaitingMonitor,
  type IspWebhook,
  type SaveSharedWebhook,
  formatDateTime,
  saveSharedWebhookSchema,
} from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Field, Input, Select, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import { Copyable, Secret } from "@/routes/isp/webhook-card.js";
import {
  createSharedWebhook,
  fetchLinks,
  fetchSharedWebhooks,
  matchMonitor,
  renameSharedWebhook,
  replaceSharedSecret,
  revokeSharedWebhook,
  webhookUrl,
} from "@/services/isp.js";

export function SharedWebhooks() {
  const stored = useQuery({
    queryKey: ["isp", "shared-webhooks"],
    queryFn: fetchSharedWebhooks,
    // Somebody setting a tool up watches here for its first message.
    refetchInterval: 30_000,
  });
  return (
    <div className="max-w-2xl pt-6">
      {stored.error ? <ErrorAlert error={stored.error} /> : null}
      {stored.data ? <List hooks={stored.data} /> : stored.isLoading ? <Spinner /> : null}
    </div>
  );
}

function List({ hooks }: { hooks: IspSharedWebhook[] }) {
  const queryClient = useQueryClient();
  const [made, setMade] = useState<IspWebhook | null>(null);
  /** The one being renamed, or "new". */
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<{
    hook: IspSharedWebhook;
    what: "secret" | "revoke";
  } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["isp"] });
  const close = async () => {
    setEditing(null);
    await refresh();
  };

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-sm font-semibold">Shared webhooks</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          One webhook for many links, so Uptime Kuma needs a single notification. Add one for each
          Uptime Kuma server. A message goes to the link with that monitor&apos;s ID.
        </p>
      </div>
      {hooks.length > 0 ? (
        <Copyable label="Shared address, the same for each" value={webhookUrl(hooks[0]!.path)} />
      ) : null}
      <ul className="space-y-3">
        {hooks.map((hook) => (
          <li
            key={hook.id}
            aria-label={hook.name}
            className="space-y-3 rounded-xl border border-border p-4"
          >
            {editing === hook.id ? (
              <NameForm
                name={hook.name}
                submit={(input) => renameSharedWebhook(hook.id, input)}
                onDone={close}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div>
                <div className="text-sm font-medium">{hook.name}</div>
                <p className="text-xs text-muted-foreground">
                  {hook.links === 1 ? "1 link" : `${hook.links} links`} ·{" "}
                  {hook.lastHeardAt
                    ? `Last heard ${formatDateTime(hook.lastHeardAt)}`
                    : "Nothing heard yet"}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {(
                    [
                      ["Rename", () => setEditing(hook.id)],
                      ["New secret", () => setAsking({ hook, what: "secret" })],
                      ["Revoke", () => setAsking({ hook, what: "revoke" })],
                    ] as const
                  ).map(([label, onClick]) => (
                    <Button
                      key={label}
                      variant="ghost"
                      size="sm"
                      aria-label={`${label}: ${hook.name}`}
                      onClick={onClick}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {made?.id === hook.id ? <Secret secret={made.secret} /> : null}
            {hook.waiting.length > 0 ? <Waiting hook={hook} onDone={refresh} /> : null}
          </li>
        ))}
      </ul>
      {editing === "new" ? (
        <NameForm
          submit={async (input) => setMade(await createSharedWebhook(input))}
          onDone={close}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
          Add a shared webhook
        </Button>
      )}
      {hooks.length > 0 ? <HowTo /> : null}
      <ConfirmDialog
        open={asking !== null}
        title={
          asking?.what === "revoke"
            ? `Revoke ${asking.hook.name}?`
            : `Make a new secret for ${asking?.hook.name ?? ""}?`
        }
        description={
          asking?.what === "revoke"
            ? "The tool using it is refused from now on, and its links are watched by nothing until you choose another. Other webhooks go on working."
            : "The tool using the present secret is refused from now on. Other webhooks go on working."
        }
        confirmLabel={asking?.what === "revoke" ? "Revoke" : "Make a new secret"}
        destructive={asking?.what === "revoke"}
        onConfirm={async () => {
          const { hook, what } = asking!;
          if (what === "revoke") await revokeSharedWebhook(hook.id);
          else setMade(await replaceSharedSecret(hook.id));
          await refresh();
        }}
        onClose={() => setAsking(null)}
      />
    </Card>
  );
}

function NameForm({
  name,
  submit,
  onDone,
  onCancel,
}: {
  name?: string;
  submit: (input: SaveSharedWebhook) => Promise<unknown>;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const form = useForm<SaveSharedWebhook, SaveSharedWebhook>({
    schema: saveSharedWebhookSchema,
    initial: { name: name ?? "" },
    toPayload: (v) => v,
    submit,
    onSuccess: onDone,
  });
  return (
    <form {...form.formProps} className="space-y-3">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <Field label="Webhook name" required error={form.errorFor("name")}>
        {(props) => (
          <Input {...props} {...form.register("name")} placeholder="Uptime Kuma, head office" />
        )}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          {name === undefined ? "Create webhook" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function HowTo() {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">How to set it up</summary>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>In Uptime Kuma, add one notification of type Webhook.</li>
        <li>Paste the address, choose JSON as the body, and paste the additional headers.</li>
        <li>Press Test, then switch it on for each internet monitor.</li>
        <li>A monitor no link has is listed here after its first message. Match it once.</li>
      </ol>
      <p className="mt-3 text-muted-foreground">
        Give each Uptime Kuma server its own webhook. Two servers give out the same monitor IDs.
      </p>
    </details>
  );
}

function Waiting({ hook, onDone }: { hook: IspSharedWebhook; onDone: () => Promise<void> }) {
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">Monitors without a link</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Nothing is recorded for these. Leave any that is not an internet link.
        </p>
      </div>
      <ul className="space-y-3">
        {hook.waiting.map((monitor) => (
          <WaitingRow
            key={monitor.monitorId}
            webhookId={hook.id}
            monitor={monitor}
            onDone={onDone}
          />
        ))}
      </ul>
    </div>
  );
}

function WaitingRow({
  webhookId,
  monitor,
  onDone,
}: {
  webhookId: string;
  monitor: IspWaitingMonitor;
  onDone: () => Promise<void>;
}) {
  const links = useQuery({ queryKey: ["isp", "links"], queryFn: fetchLinks });
  const [linkId, setLinkId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const name = monitor.name ?? `Monitor ${monitor.monitorId}`;
  const match = async () => {
    setBusy(true);
    setError(null);
    try {
      await matchMonitor(webhookId, { monitorId: monitor.monitorId, linkId });
      await onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-medium">{name}</div>
          <div className="text-xs text-muted-foreground">
            Monitor ID {monitor.monitorId} · {formatDateTime(monitor.at)}
          </div>
        </div>
        <Badge tone={monitor.state === "down" ? "danger" : "success"}>
          {monitor.state === "down" ? "Down" : "Up"}
        </Badge>
      </div>
      {error ? <ErrorAlert error={error} /> : null}
      {monitor.clash ? (
        <p className="text-sm text-muted-foreground">
          Several links have this monitor ID on this webhook. Open them and leave it on only one.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label={`Link for ${name}`}
            className="w-64"
            value={linkId}
            onChange={(e) => setLinkId(e.target.value)}
          >
            <option value="">Choose a link</option>
            {(links.data ?? [])
              .filter((l) => l.status === "active")
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                  {l.sharedWebhookId && l.monitorId ? ` (now monitor ${l.monitorId})` : ""}
                </option>
              ))}
          </Select>
          <Button
            size="sm"
            aria-label={`Match ${name}`}
            disabled={!linkId || busy}
            onClick={() => void match()}
          >
            {busy ? <Spinner /> : null}
            Match
          </Button>
        </div>
      )}
    </li>
  );
}
