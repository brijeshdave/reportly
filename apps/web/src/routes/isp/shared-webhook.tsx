// Author: Brijesh Dave <https://github.com/brijeshdave>
// One webhook for every link of the company, and the monitors still to be given a link.
import { type IspSharedWebhook, type IspWaitingMonitor, formatDateTime } from "@reportly/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Select, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card } from "@/components/ui/primitives.js";
import { Copyable, Secret } from "@/routes/isp/webhook-card.js";
import {
  fetchLinks,
  fetchSharedWebhook,
  makeSharedWebhook,
  matchMonitor,
  revokeSharedWebhook,
  webhookUrl,
} from "@/services/isp.js";

export function SharedWebhook() {
  const stored = useQuery({
    queryKey: ["isp", "shared-webhook"],
    queryFn: fetchSharedWebhook,
    // Somebody setting the tool up watches here for its first message.
    refetchInterval: 30_000,
  });
  return (
    <div className="max-w-2xl pt-6">
      {stored.error ? <ErrorAlert error={stored.error} /> : null}
      {stored.data ? <Editor hook={stored.data} /> : stored.isLoading ? <Spinner /> : null}
    </div>
  );
}

function Editor({ hook }: { hook: IspSharedWebhook }) {
  const queryClient = useQueryClient();
  const [secret, setSecret] = useState<string | null>(null);
  const [asking, setAsking] = useState<"secret" | "revoke" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["isp"] });
  const make = async () => {
    setSecret((await makeSharedWebhook()).secret);
    await refresh();
  };
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await make();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-sm font-semibold">Shared webhook</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          One address for every link, so Uptime Kuma needs a single notification. Each message goes
          to the link with that monitor&apos;s ID.
        </p>
      </div>
      {error ? <ErrorAlert error={error} /> : null}
      {hook.setAt ? (
        <>
          <Copyable label="Shared address" value={webhookUrl(hook.path)} />
          {secret ? <Secret secret={secret} /> : null}
          <p className="text-xs text-muted-foreground">
            {hook.lastHeardAt
              ? `Last heard ${formatDateTime(hook.lastHeardAt)}`
              : "Nothing heard yet"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => setAsking("secret")}>
              New secret
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAsking("revoke")}>
              Revoke
            </Button>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">How to set it up</summary>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>In Uptime Kuma, add one notification of type Webhook.</li>
              <li>Paste the address, choose JSON as the body, and paste the additional headers.</li>
              <li>Press Test, then switch it on for each internet monitor.</li>
              <li>A monitor no link has is listed here after its first message. Match it once.</li>
            </ol>
            <p className="mt-3 text-muted-foreground">
              Use it with one Uptime Kuma server only. Two servers give out the same monitor IDs.
            </p>
          </details>
          {hook.waiting.length > 0 ? <Waiting monitors={hook.waiting} onDone={refresh} /> : null}
        </>
      ) : (
        <Button size="sm" disabled={busy} onClick={() => void create()}>
          {busy ? <Spinner /> : null}
          Create shared webhook
        </Button>
      )}
      <ConfirmDialog
        open={asking !== null}
        title={
          asking === "revoke" ? "Revoke the shared webhook?" : "Make a new secret for every link?"
        }
        description="A tool using the present secret is refused from now on. The links' own webhooks go on working."
        confirmLabel={asking === "revoke" ? "Revoke" : "Make a new secret"}
        destructive={asking === "revoke"}
        onConfirm={async () => {
          if (asking === "secret") return make();
          await revokeSharedWebhook();
          setSecret(null);
          await refresh();
        }}
        onClose={() => setAsking(null)}
      />
    </Card>
  );
}

function Waiting({
  monitors,
  onDone,
}: {
  monitors: IspWaitingMonitor[];
  onDone: () => Promise<void>;
}) {
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">Monitors without a link</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Nothing is recorded for these. Leave any that is not an internet link.
        </p>
      </div>
      <ul className="space-y-3">
        {monitors.map((monitor) => (
          <WaitingRow key={monitor.monitorId} monitor={monitor} onDone={onDone} />
        ))}
      </ul>
    </div>
  );
}

function WaitingRow({
  monitor,
  onDone,
}: {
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
      await matchMonitor({ monitorId: monitor.monitorId, linkId });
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
          Several links have this monitor ID. Open them and leave it on only one.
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
                  {l.monitorId ? ` (now monitor ${l.monitorId})` : ""}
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
