// Author: Brijesh Dave <https://github.com/brijeshdave>
// The address and secret a monitoring tool uses for one link, and how to enter them.
import { type IspLink, type IspWebhook, formatDateTime } from "@reportly/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Input } from "@/components/ui/form.js";
import { Button, Card } from "@/components/ui/primitives.js";
import { createWebhook, revokeWebhook, webhookUrl } from "@/services/isp.js";

export function WebhookCard({ link }: { link: IspLink }) {
  const queryClient = useQueryClient();
  const [made, setMade] = useState<IspWebhook | null>(null);
  const [asking, setAsking] = useState<"replace" | "revoke" | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["isp", "links"] });
  const create = useMutation({
    mutationFn: () => createWebhook(link.id),
    onSuccess: async (webhook) => {
      setMade(webhook);
      await refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: () => revokeWebhook(link.id),
    onSuccess: async () => {
      setMade(null);
      await refresh();
    },
  });
  const url = webhookUrl(made?.path ?? `/isp/hook/${link.id}`);

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-sm font-semibold">Webhook</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {link.webhookSetAt
            ? `On since ${formatDateTime(link.webhookSetAt)}. ${
                link.lastSignalAt
                  ? `Last heard from ${formatDateTime(link.lastSignalAt)}.`
                  : "Nothing heard yet."
              }`
            : "Lets a monitoring tool say this link is up or down."}
        </p>
      </div>
      {create.error ? <ErrorAlert error={create.error} /> : null}
      {link.webhookSetAt ? <Copyable label="Address" value={url} /> : null}
      {made ? (
        <>
          <Alert tone="warning">Copy the secret now. It is not shown again.</Alert>
          <Copyable label="Secret" value={made.secret} />
          <Copyable
            label="Uptime Kuma: additional headers"
            value={JSON.stringify({ Authorization: `Bearer ${made.secret}` })}
          />
        </>
      ) : null}
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={create.isPending}
          onClick={() => (link.webhookSetAt ? setAsking("replace") : create.mutate())}
        >
          {link.webhookSetAt ? "New secret" : "Create webhook"}
        </Button>
        {link.webhookSetAt ? (
          <Button variant="ghost" size="sm" onClick={() => setAsking("revoke")}>
            Revoke
          </Button>
        ) : null}
      </div>
      {link.webhookSetAt ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">How to set it up</summary>
          <div className="mt-3 space-y-3 text-muted-foreground">
            <p>
              <strong className="text-foreground">Uptime Kuma.</strong> Add a notification of type
              Webhook, paste the address, choose JSON as the body, and paste the additional headers.
              Use a separate notification for each link.
            </p>
            <p>
              <strong className="text-foreground">Power Automate, n8n and others.</strong> Send an
              HTTP POST to the address with the header <code>X-Webhook-Secret</code> and this body:
            </p>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
              {'{ "status": "down", "message": "Ping failed" }'}
            </pre>
            <p>
              Send <code>&quot;up&quot;</code> when it is back. The secret never goes in the
              address.
            </p>
          </div>
        </details>
      ) : null}
      <ConfirmDialog
        open={asking !== null}
        title={asking === "revoke" ? "Revoke this webhook?" : "Make a new secret?"}
        description="The tool using the present secret is refused from now on."
        confirmLabel={asking === "revoke" ? "Revoke" : "Make a new secret"}
        onConfirm={async () => {
          if (asking === "revoke") await revoke.mutateAsync();
          else await create.mutateAsync();
        }}
        onClose={() => setAsking(null)}
      />
    </Card>
  );
}

/** A value to carry elsewhere. Selected on focus, as copying needs a secure address. */
function Copyable({ label, value }: { label: string; value: string }) {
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
