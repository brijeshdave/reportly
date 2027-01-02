// Author: Brijesh Dave <https://github.com/brijeshdave>
// The tools that may report on one link: each with its own secret, and how to enter it.
import {
  type IspLink,
  type IspWebhook,
  type IspWebhookInfo,
  type SaveIspWebhook,
  formatDateTime,
  formatDurationMinutes,
  saveIspWebhookSchema,
} from "@reportly/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Field, Input, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card } from "@/components/ui/primitives.js";
import { useForm } from "@/hooks/use-form.js";
import {
  createWebhook,
  replaceSecret,
  revokeWebhook,
  updateWebhook,
  webhookUrl,
} from "@/services/isp.js";

export function WebhookCard({ link }: { link: IspLink }) {
  const queryClient = useQueryClient();
  const [made, setMade] = useState<IspWebhook | null>(null);
  /** The one being changed, or "new". */
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ hook: IspWebhookInfo; what: "secret" | "revoke" } | null>(
    null,
  );
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["isp", "links"] });
  const close = async () => {
    setEditing(null);
    await refresh();
  };

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-sm font-semibold">Webhooks</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Let a monitoring tool say this link is up or down. Give each tool its own, so one can be
          changed without stopping the others.
        </p>
      </div>
      {link.webhooks.length > 0 ? (
        <Copyable label="Address, the same for each" value={webhookUrl(`/isp/hook/${link.id}`)} />
      ) : null}
      <ul className="space-y-3">
        {link.webhooks.map((hook) => (
          <li key={hook.id} className="space-y-2 rounded-xl border border-border p-3">
            {editing === hook.id ? (
              <WebhookForm
                hook={hook}
                submit={(input) => updateWebhook(link.id, hook.id, input)}
                onDone={close}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium">{hook.name}</span>
                  {hook.silent ? <Badge tone="warning">Gone quiet</Badge> : null}
                </div>
                <p className="text-xs text-muted-foreground">
                  {hook.lastHeardAt
                    ? `Last heard ${formatDateTime(hook.lastHeardAt)}`
                    : "Nothing heard yet"}
                  {hook.expectMinutes
                    ? ` · Should call every ${formatDurationMinutes(hook.expectMinutes)}`
                    : ""}
                </p>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["Change", () => setEditing(hook.id)],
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
              </>
            )}
            {made?.id === hook.id ? <Secret secret={made.secret} /> : null}
          </li>
        ))}
      </ul>
      {editing === "new" ? (
        <WebhookForm
          submit={async (input) => setMade(await createWebhook(link.id, input))}
          onDone={close}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
          Add a webhook
        </Button>
      )}
      {link.webhooks.length > 0 ? <HowTo /> : null}
      <ConfirmDialog
        open={asking !== null}
        title={
          asking?.what === "revoke"
            ? `Revoke ${asking.hook.name}?`
            : `Make a new secret for ${asking?.hook.name ?? ""}?`
        }
        description="The tool using the present secret is refused from now on. Other webhooks go on working."
        confirmLabel={asking?.what === "revoke" ? "Revoke" : "Make a new secret"}
        destructive={asking?.what === "revoke"}
        onConfirm={async () => {
          const { hook, what } = asking!;
          if (what === "revoke") await revokeWebhook(link.id, hook.id);
          else setMade(await replaceSecret(link.id, hook.id));
          await refresh();
        }}
        onClose={() => setAsking(null)}
      />
    </Card>
  );
}

function WebhookForm({
  hook,
  submit,
  onDone,
  onCancel,
}: {
  hook?: IspWebhookInfo;
  submit: (input: SaveIspWebhook) => Promise<unknown>;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const form = useForm<{ name: string; expectMinutes: string }, SaveIspWebhook>({
    schema: saveIspWebhookSchema,
    initial: { name: hook?.name ?? "", expectMinutes: String(hook?.expectMinutes ?? "") },
    toPayload: (v) => ({
      name: v.name,
      expectMinutes: v.expectMinutes.trim() === "" ? null : Number(v.expectMinutes),
    }),
    submit,
    onSuccess: onDone,
  });
  return (
    <form {...form.formProps} className="space-y-3">
      {form.formError ? <ErrorAlert error={form.formError} /> : null}
      <Field label="Tool" required error={form.errorFor("name")}>
        {(props) => <Input {...props} {...form.register("name")} placeholder="Uptime Kuma" />}
      </Field>
      <Field
        label="Should call every (minutes)"
        hint="You are told if it stops. Leave empty for a tool that only calls when something changes, as Uptime Kuma does."
        error={form.errorFor("expectMinutes")}
      >
        {(props) => (
          <Input
            {...props}
            {...form.register("expectMinutes")}
            className="w-32"
            inputMode="numeric"
          />
        )}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={form.submitting}>
          {form.submitting ? <Spinner /> : null}
          {hook ? "Save" : "Create webhook"}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function Secret({ secret }: { secret: string }) {
  return (
    <div className="space-y-3">
      <Alert tone="warning">Copy the secret now. It is not shown again.</Alert>
      <Copyable label="Secret" value={secret} />
      <Copyable
        label="Uptime Kuma: additional headers"
        value={JSON.stringify({ Authorization: `Bearer ${secret}` })}
      />
    </div>
  );
}

function HowTo() {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">How to set it up</summary>
      <div className="mt-3 space-y-3 text-muted-foreground">
        <p>
          <strong className="text-foreground">Uptime Kuma.</strong> Add a notification of type
          Webhook, paste the address, choose JSON as the body, and paste the additional headers. To
          use one notification for every link, make the shared webhook under Internet links, Setup
          instead.
        </p>
        <p>
          <strong className="text-foreground">Power Automate, n8n and others.</strong> Send an HTTP
          POST to the address with the header <code>X-Webhook-Secret</code> and this body:
        </p>
        <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
          {'{ "status": "down", "message": "Ping failed" }'}
        </pre>
        <p>
          Send <code>&quot;up&quot;</code> when it is back. On a timer, send{" "}
          <code>&quot;alive&quot;</code> to say only that the tool is running. The secret never goes
          in the address.
        </p>
      </div>
    </details>
  );
}

/** A value to carry elsewhere. Selected on focus, as copying needs a secure address. */
export function Copyable({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted-foreground">{label}</div>
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label={label}
          value={value}
          className="font-mono text-xs"
          onFocus={(e) => e.target.select()}
        />
        {navigator.clipboard ? (
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Copy ${label.toLowerCase()}`}
            onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
