// Author: Brijesh Dave <https://github.com/brijeshdave>
// The runs: preview one, read what it would do, apply it, undo it.
import {
  type DeviceSyncConfig,
  PERMISSIONS,
  SYNC_TARGET_LABELS,
  type SyncItem,
  type SyncLookup,
  type SyncRun,
  type SyncRunSummary,
  formatDateTime,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import { ConfirmDialog } from "@/components/confirm-dialog.js";
import { SearchableSelect } from "@/components/searchable-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Select, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives.js";
import {
  applySync,
  fetchSyncRun,
  fetchSyncRuns,
  fetchSyncTargets,
  previewSync,
  restoreSync,
  saveSyncConfig,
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
  missing: "Gone from Snipe-IT",
  skip: "Skipped",
};

/** Enough to check by eye. The filter is how somebody reaches the rest. */
const SHOWN = 200;

export function SyncRuns({ config }: { config: DeviceSyncConfig }) {
  const queryClient = useQueryClient();
  const canRun = usePermission(PERMISSIONS.DEVICE_SYNC_RUN);
  const [openId, setOpenId] = useState<string | null>(null);
  const runs = useQuery({ queryKey: ["device-sync", "runs"], queryFn: fetchSyncRuns });

  const preview = useMutation({
    mutationFn: previewSync,
    onSuccess: async (run) => {
      setOpenId(run.id);
      await queryClient.invalidateQueries({ queryKey: ["device-sync", "runs"] });
    },
  });

  if (runs.isLoading) return <Spinner />;
  if (runs.error || !runs.data) return <ErrorAlert error={runs.error} />;

  const shownId = openId ?? runs.data[0]?.id ?? null;
  return (
    <div className="flex flex-col gap-4 pt-6">
      {preview.error ? <ErrorAlert error={preview.error} /> : null}
      {canRun ? (
        <div className="flex items-center gap-3">
          <Button disabled={!config.tokenSet || preview.isPending} onClick={() => preview.mutate()}>
            {preview.isPending ? <Spinner /> : null}
            Preview a sync
          </Button>
          <span className="text-sm text-muted-foreground">
            {config.tokenSet
              ? "Compares the two and changes nothing."
              : "Connect to Snipe-IT on the Setup tab first."}
          </span>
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
              {run.trigger === "schedule" ? "Daily" : (run.startedByName ?? "By hand")}
            </option>
          ))}
        </Select>
      )}
      {shownId ? (
        <RunDetail
          key={shownId}
          id={shownId}
          config={config}
          newest={runs.data[0]?.id === shownId}
          newestApplied={runs.data.find((r) => r.status === "applied")?.id === shownId}
          canRun={canRun}
        />
      ) : null}
    </div>
  );
}

function RunDetail({
  id,
  config,
  newest,
  newestApplied,
  canRun,
}: {
  id: string;
  config: DeviceSyncConfig;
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
  const [only, setOnly] = useState<SyncItem["action"] | "problems" | "all">("all");

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["device-sync"] });
    await queryClient.invalidateQueries({ queryKey: ["devices"] });
  };

  if (run.isLoading) return <Spinner />;
  if (run.error || !run.data) return <ErrorAlert error={run.error} />;
  const { counts, items, status, error } = run.data;

  const rows = items.filter(
    (i) => only === "all" || (only === "problems" ? i.problems.length > 0 : i.action === only),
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
          {counts.missing} gone · {counts.skip} skipped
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
      {canManage && newest ? <MatchNames run={run.data} config={config} /> : null}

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
                    <td className="whitespace-nowrap py-2 pr-4">{ACTION_LABELS[item.action]}</td>
                    <td className="space-y-0.5 py-2">
                      {item.changes.map((change) => (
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
        description={`${counts.create} devices will be added and ${counts.update} updated. You can undo it from this page.`}
        confirmLabel="Apply"
        onConfirm={async () => {
          await applySync(id);
          await refresh();
        }}
        onClose={() => setAsking(null)}
      />
      <ConfirmDialog
        open={asking === "restore"}
        title="Undo this sync?"
        description="Every field it changed goes back, and the devices it added are removed. Anything edited or used since is kept."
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

/** Names with nothing here to match, each matched once and remembered. */
function MatchNames({ run, config }: { run: SyncRun; config: DeviceSyncConfig }) {
  const queryClient = useQueryClient();
  const names = new Map<string, { target: SyncLookup; name: string; devices: number }>();
  for (const { target, name } of run.items.flatMap((i) => i.unmatched)) {
    const key = `${target}:${name.toLowerCase()}`;
    const seen = names.get(key);
    names.set(key, { target, name, devices: (seen?.devices ?? 0) + 1 });
  }

  const targets = useQuery({
    queryKey: ["device-sync", "targets"],
    queryFn: fetchSyncTargets,
    enabled: names.size > 0,
  });
  const [picked, setPicked] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const { tokenSet: _tokenSet, ...stored } = config;
      const added = [...names].flatMap(([key, { target, name }]) =>
        picked[key] ? [{ target, externalName: name, targetId: picked[key] }] : [],
      );
      const replaced = new Set(added.map((a) => `${a.target}:${a.externalName.toLowerCase()}`));
      return saveSyncConfig({
        ...stored,
        aliases: [
          ...stored.aliases.filter(
            (a) => !replaced.has(`${a.target}:${a.externalName.toLowerCase()}`),
          ),
          ...added,
        ],
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["device-sync", "config"] });
    },
  });

  if (names.size === 0) return null;
  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <div>
        <h3 className="text-sm font-semibold">Names with no match here</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose what each one means and it is remembered. One left alone stays as it is on the
          device.
        </p>
      </div>
      {save.error ? <ErrorAlert error={save.error} /> : null}
      {save.isSuccess ? (
        <Alert tone="success">Saved. Preview again to see the difference.</Alert>
      ) : null}
      <ul className="space-y-2">
        {[...names].map(([key, { target, name, devices }]) => (
          <li key={key} className="grid items-center gap-2 sm:grid-cols-[1fr_18rem]">
            <span className="text-sm">
              <span className="text-muted-foreground">{SYNC_TARGET_LABELS[target]}:</span> {name}{" "}
              <span className="text-muted-foreground">
                ({devices} {devices === 1 ? "device" : "devices"})
              </span>
            </span>
            <SearchableSelect
              ariaLabel={`${SYNC_TARGET_LABELS[target]} ${name} means`}
              value={picked[key] ?? ""}
              onChange={(value) => setPicked((now) => ({ ...now, [key]: value }))}
              options={(targets.data?.[target] ?? []).map((t) => ({ value: t.id, label: t.name }))}
              placeholder="Leave unmatched"
            />
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        disabled={save.isPending || !Object.values(picked).some(Boolean)}
        onClick={() => save.mutate()}
      >
        Remember these
      </Button>
    </div>
  );
}
