// Author: Brijesh Dave <https://github.com/brijeshdave>
// The runs: preview one, read what it would do, apply it, undo it.
import {
  type DeviceSyncConfig,
  PERMISSIONS,
  SYNC_TARGET_LABELS,
  type SyncItem,
  type SyncRunSummary,
  formatDateTime,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { usePermission } from "@/components/can.js";
import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Select, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives.js";
import {
  applySync,
  fetchSyncRun,
  fetchSyncRuns,
  previewSync,
  restoreSync,
  syncNow,
} from "@/services/device-sync.js";

const STATUS: Record<
  SyncRunSummary["status"],
  { label: string; tone: "info" | "success" | "neutral" | "danger" }
> = {
  preview: { label: "Preview", tone: "info" },
  applied: { label: "Applied", tone: "success" },
  restored: { label: "Undone", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

const ACTION_LABELS: Record<SyncItem["action"], string> = {
  create: "New",
  update: "Changed",
  missing: "Not in Snipe-IT",
  remove: "Removed",
  skip: "Skipped",
};

/** Enough to check by eye. The filter is how somebody reaches the rest. */
const SHOWN = 200;

export function SyncRuns({ config }: { config: DeviceSyncConfig }) {
  const queryClient = useQueryClient();
  const canRun = usePermission(PERMISSIONS.DEVICE_SYNC_RUN);
  const [openId, setOpenId] = useState<string | null>(null);
  const [removeOthers, setRemoveOthers] = useState(false);
  const [askingNow, setAskingNow] = useState(false);
  const runs = useQuery({ queryKey: ["device-sync", "runs"], queryFn: fetchSyncRuns });

  const preview = useMutation({
    mutationFn: () => previewSync(removeOthers),
    onSuccess: async (run) => {
      setOpenId(run.id);
      await queryClient.invalidateQueries({ queryKey: ["device-sync", "runs"] });
    },
  });

  // It finishes in the background, so what it did is fetched when it stops.
  const wasRunning = useRef(config.running);
  useEffect(() => {
    if (wasRunning.current && !config.running) {
      setOpenId(null);
      void queryClient.invalidateQueries({ queryKey: ["device-sync", "runs"] });
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
    }
    wasRunning.current = config.running;
  }, [config.running, queryClient]);

  if (runs.isLoading) return <Spinner />;
  if (runs.error || !runs.data) return <ErrorAlert error={runs.error} />;

  const shownId = openId ?? runs.data[0]?.id ?? null;
  return (
    <div className="flex flex-col gap-4 pt-6">
      {preview.error ? <ErrorAlert error={preview.error} /> : null}
      <SyncState config={config} />
      {canRun ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Button
              disabled={!config.tokenSet || config.running || preview.isPending}
              onClick={() => setAskingNow(true)}
            >
              Sync now
            </Button>
            <span className="text-sm text-muted-foreground">
              Applies every change straight away. Nothing is removed.
            </span>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={removeOthers}
              onChange={(e) => setRemoveOthers(e.target.checked)}
            />
            <span>
              Remove devices that are not in Snipe-IT
              <span className="block text-muted-foreground">
                One with journal entries is kept and marked inactive. Printers with cartridges or
                counters, and anything outside the categories you chose, are left alone.
              </span>
            </span>
          </label>
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              disabled={!config.tokenSet || config.running || preview.isPending}
              onClick={() => preview.mutate()}
            >
              {preview.isPending ? <Spinner /> : null}
              Preview a sync
            </Button>
            <span className="text-sm text-muted-foreground">
              {config.tokenSet
                ? "Compares the two and changes nothing."
                : "Connect to Snipe-IT on the Setup tab first."}
            </span>
          </div>
        </div>
      ) : null}

      {runs.data.length === 0 ? (
        <EmptyState
          icon={RefreshCw}
          title="No syncs yet"
          description="A preview shows what would change first."
        />
      ) : (
        <Select
          aria-label="Sync run"
          className="max-w-xl"
          value={shownId ?? ""}
          onChange={(e) => setOpenId(e.target.value)}
        >
          {runs.data.map((run) => (
            <option key={run.id} value={run.id}>
              {formatDateTime(run.createdAt)} · {STATUS[run.status].label} ·{" "}
              {run.trigger === "schedule" ? "Automatic" : (run.startedByName ?? "By hand")}
            </option>
          ))}
        </Select>
      )}
      {shownId ? (
        <RunDetail
          key={shownId}
          id={shownId}
          newest={runs.data[0]?.id === shownId}
          newestApplied={runs.data.find((r) => r.status === "applied")?.id === shownId}
          canRun={canRun}
        />
      ) : null}

      <ConfirmDialog
        open={askingNow}
        title="Sync now?"
        description="Devices are added and changed to match Snipe-IT, without a preview. You can undo it from this page."
        confirmLabel="Sync now"
        onConfirm={async () => {
          queryClient.setQueryData(["device-sync", "config"], await syncNow());
        }}
        onClose={() => setAskingNow(false)}
      />
    </div>
  );
}

function scheduleText(config: DeviceSyncConfig): string {
  if (config.everyHours !== null) {
    return `Syncs by itself every ${config.everyHours === 1 ? "hour" : `${config.everyHours} hours`}.`;
  }
  if (config.dailyHour !== null) {
    return `Syncs by itself every day at ${String(config.dailyHour).padStart(2, "0")}:00.`;
  }
  return "Syncs only by hand.";
}

/** Whether one is going on, when it last did and will again, and what is stopping it. */
function SyncState({ config }: { config: DeviceSyncConfig }) {
  if (!config.tokenSet) return null;
  return (
    <div className="space-y-3">
      <p className="text-sm" role="status">
        {config.running ? (
          <span className="flex items-center gap-2 font-medium">
            <Spinner /> A sync is running. Another can start when it has finished.
          </span>
        ) : (
          <>
            {scheduleText(config)}
            {config.lastCheckedAt ? ` Last synced ${formatDateTime(config.lastCheckedAt)}.` : ""}
            {config.nextRunAt
              ? Date.parse(config.nextRunAt) > Date.now()
                ? ` Next ${formatDateTime(config.nextRunAt)}.`
                : " Next within a few minutes."
              : ""}
          </>
        )}
      </p>
      {config.paused ? (
        <Alert tone="warning">
          Automatic syncs are paused because one was undone. They start again after you apply a
          preview or use Sync now.
        </Alert>
      ) : null}
      {config.lastError ? (
        <Alert tone="error">The last automatic sync failed: {config.lastError}</Alert>
      ) : null}
    </div>
  );
}

function RunDetail({
  id,
  newest,
  newestApplied,
  canRun,
}: {
  id: string;
  newest: boolean;
  newestApplied: boolean;
  canRun: boolean;
}) {
  const queryClient = useQueryClient();
  const canManage = usePermission(PERMISSIONS.DEVICE_SYNC_MANAGE);
  const run = useQuery({
    queryKey: ["device-sync", "run", id],
    queryFn: () => fetchSyncRun(id),
  });
  const [asking, setAsking] = useState<"apply" | "restore" | null>(null);
  const [only, setOnly] = useState<SyncItem["action"] | "problems" | "updateOnly" | "all">("all");

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["device-sync"] });
    await queryClient.invalidateQueries({ queryKey: ["devices"] });
  };

  if (run.isLoading) return <Spinner />;
  if (run.error || !run.data) return <ErrorAlert error={run.error} />;
  const { counts, items, status, error } = run.data;

  const rows = items.filter(
    (i) =>
      only === "all" ||
      (only === "problems"
        ? i.problems.length > 0
        : only === "updateOnly"
          ? i.updateOnly === true
          : i.action === only),
  );
  const changes = items.filter(
    (i) => i.action !== "skip" && (i.changes.length > 0 || i.newlyMatched),
  ).length;
  const leftAlone = items.filter((i) => i.applied === false && i.action !== "skip").length;

  return (
    <Card className="space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
        <span className="text-sm">
          {counts.create} new · {counts.update} changed · {counts.unchanged} the same ·{" "}
          {counts.remove} removed · {counts.missing} not in Snipe-IT · {counts.skip} skipped
        </span>
        <span className="ml-auto flex gap-2">
          {canRun && status === "preview" && newest && changes > 0 ? (
            <Button size="sm" onClick={() => setAsking("apply")}>
              Apply
            </Button>
          ) : null}
          {canRun && newestApplied ? (
            <Button size="sm" variant="secondary" onClick={() => setAsking("restore")}>
              Undo this sync
            </Button>
          ) : null}
        </span>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {leftAlone > 0 ? (
        <Alert tone="warning">
          {leftAlone} left as they were, because they had changed here since the preview.
        </Alert>
      ) : null}
      {counts.unmatched > 0 && newest && status === "preview" ? (
        <Alert tone="warning">
          {counts.unmatched} devices have a site, department or type with no match here.{" "}
          {canManage ? (
            <Link to="/device-sync" search={{ tab: "matching" }} className="font-medium underline">
              Match the names
            </Link>
          ) : null}
        </Alert>
      ) : null}

      {items.length > 0 ? (
        <>
          <Select
            aria-label="Show"
            className="w-56"
            value={only}
            onChange={(e) => setOnly(e.target.value as typeof only)}
          >
            <option value="all">Everything</option>
            <option value="problems">Needs attention</option>
            <option value="updateOnly">Printers and others only updated</option>
            {Object.entries(ACTION_LABELS).map(([action, label]) => (
              <option key={action} value={action}>
                {label}
              </option>
            ))}
          </Select>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4 font-medium">Device</th>
                  <th className="py-2 pr-4 font-medium">What</th>
                  <th className="py-2 font-medium">Changes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border border-t border-border">
                {rows.slice(0, SHOWN).map((item) => (
                  <tr key={`${item.externalId}:${item.deviceId}`} className="align-top">
                    <td className="py-2 pr-4 font-medium">{item.label}</td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {ACTION_LABELS[item.action]}
                      {item.updateOnly ? (
                        <div className="text-xs text-muted-foreground">Update only</div>
                      ) : null}
                    </td>
                    <td className="space-y-0.5 py-2">
                      {(item.action === "remove" ? [] : item.changes).map((change) => (
                        <div key={change.target}>
                          <span className="text-muted-foreground">
                            {SYNC_TARGET_LABELS[change.target]}:
                          </span>{" "}
                          {item.action === "create" ? null : (
                            <>
                              <span className="line-through opacity-60">
                                {change.beforeLabel ?? "blank"}
                              </span>{" "}
                              →{" "}
                            </>
                          )}
                          {change.afterLabel ?? "blank"}
                        </div>
                      ))}
                      {item.changes.length === 0 && item.newlyMatched ? (
                        <div className="text-muted-foreground">Matched, nothing to change</div>
                      ) : null}
                      {item.problems.map((problem) => (
                        <div key={problem} className="text-warning">
                          {problem}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > SHOWN ? (
            <p className="text-sm text-muted-foreground">
              Showing {SHOWN} of {rows.length}. Applying covers all of them.
            </p>
          ) : null}
        </>
      ) : null}

      <ConfirmDialog
        open={asking === "apply"}
        title="Apply this sync?"
        description={`${counts.create} devices will be added, ${counts.update} updated and ${counts.remove} removed. You can undo it from this page.`}
        confirmLabel="Apply"
        destructive={counts.remove > 0}
        onConfirm={async () => {
          await applySync(id);
          await refresh();
        }}
        onClose={() => setAsking(null)}
      />
      <ConfirmDialog
        open={asking === "restore"}
        title="Undo this sync?"
        description="Every field it changed goes back, and the devices it added are removed, and those it removed come back. Anything edited or used since is kept."
        confirmLabel="Undo"
        destructive
        onConfirm={async () => {
          await restoreSync(id);
          await refresh();
        }}
        onClose={() => setAsking(null)}
      />
    </Card>
  );
}
