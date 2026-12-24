// Author: Brijesh Dave <https://github.com/brijeshdave>
// What each of Snipe-IT's site, department and type names means here.
import {
  type DeviceSyncConfig,
  NEW_TYPE_PREFIX,
  SYNC_TARGET_LABELS,
  type SyncLookup,
  type SyncName,
} from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { useState } from "react";

import { SearchableSelect } from "@/components/searchable-select.js";
import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Alert, Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, EmptyState } from "@/components/ui/primitives.js";
import {
  fetchSyncRun,
  fetchSyncRuns,
  fetchSyncTargets,
  saveSyncConfig,
} from "@/services/device-sync.js";

const ORDER: SyncLookup[] = ["locationId", "departmentId", "typeId"];
const HEADINGS: Record<SyncLookup, string> = {
  locationId: "Sites",
  departmentId: "Departments",
  typeId: "Types",
};

const keyOf = (target: string, name: string) =>
  `${target}:${name.trim().toLowerCase().replace(/\s+/g, " ")}`;

export function SyncMatching({ config }: { config: DeviceSyncConfig }) {
  const queryClient = useQueryClient();
  const runs = useQuery({ queryKey: ["device-sync", "runs"], queryFn: fetchSyncRuns });
  // A failed run met no names, so it has nothing to say here.
  const latest = runs.data?.find((r) => r.status !== "failed")?.id;
  const run = useQuery({
    queryKey: ["device-sync", "run", latest],
    queryFn: () => fetchSyncRun(latest!),
    enabled: latest !== undefined,
  });
  const targets = useQuery({ queryKey: ["device-sync", "targets"], queryFn: fetchSyncTargets });
  /** Only what was changed here; everything else shows what is saved or matched by name. */
  const [picked, setPicked] = useState<Record<string, string>>({});

  const saved = new Map(config.aliases.map((a) => [keyOf(a.target, a.externalName), a.targetId]));
  const save = useMutation({
    mutationFn: () => {
      const { tokenSet: _tokenSet, ...stored } = config;
      const names = new Map((run.data?.names ?? []).map((n) => [keyOf(n.target, n.name), n]));
      return saveSyncConfig({
        ...stored,
        aliases: [
          ...stored.aliases.filter((a) => !(keyOf(a.target, a.externalName) in picked)),
          ...Object.entries(picked).flatMap(([key, targetId]) => {
            const name = names.get(key);
            return name && targetId
              ? [{ target: name.target, externalName: name.name, targetId }]
              : [];
          }),
        ],
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["device-sync", "config"] });
      setPicked({});
    },
  });

  if (runs.isLoading || run.isLoading || targets.isLoading) return <Spinner />;
  const error = runs.error ?? run.error ?? targets.error;
  if (error) return <ErrorAlert error={error} />;

  const names = run.data?.names ?? [];
  if (names.length === 0) {
    return (
      <div className="pt-6">
        <EmptyState
          icon={Link2}
          title="No names yet"
          description="Preview a sync first. Every site, department and type it meets is listed here."
        />
      </div>
    );
  }

  const valueOf = ({ target, name, matchId }: SyncName) => {
    const key = keyOf(target, name);
    const byName = matchId?.startsWith(NEW_TYPE_PREFIX) ? "" : (matchId ?? "");
    return picked[key] ?? saved.get(key) ?? byName;
  };

  return (
    <div className="flex max-w-4xl flex-col gap-4 pt-6">
      <p className="text-sm text-muted-foreground">
        Choose what each Snipe-IT name means here. A name left empty changes nothing on its devices.
      </p>
      {ORDER.map((target) => {
        const rows = names.filter((n) => n.target === target);
        if (rows.length === 0) return null;
        const options = (targets.data?.[target] ?? []).map((t) => ({ value: t.id, label: t.name }));
        return (
          <Card key={target} className="space-y-3 p-6">
            <h2 className="text-sm font-semibold">{HEADINGS[target]}</h2>
            <ul className="space-y-2">
              {rows.map((row) => {
                const value = valueOf(row);
                const willCreate = !value && row.matchId?.startsWith(NEW_TYPE_PREFIX);
                return (
                  <li
                    key={row.name}
                    className="grid items-center gap-2 sm:grid-cols-[1fr_7rem_18rem]"
                  >
                    <span className="text-sm">
                      {row.name}{" "}
                      <span className="text-muted-foreground">
                        ({row.devices} {row.devices === 1 ? "device" : "devices"})
                      </span>
                    </span>
                    <span>
                      {value ? null : (
                        <Badge tone={willCreate ? "info" : "warning"}>
                          {willCreate ? "New type" : "No match"}
                        </Badge>
                      )}
                    </span>
                    <SearchableSelect
                      ariaLabel={`${SYNC_TARGET_LABELS[target]} ${row.name} means`}
                      value={value}
                      onChange={(next) =>
                        setPicked((now) => ({ ...now, [keyOf(target, row.name)]: next }))
                      }
                      options={options}
                      placeholder={willCreate ? "Create it" : "Leave unmatched"}
                    />
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
      {save.error ? <ErrorAlert error={save.error} /> : null}
      {save.isSuccess && Object.keys(picked).length === 0 ? (
        <Alert tone="success">Saved. Preview again to see the difference.</Alert>
      ) : null}
      <div>
        <Button
          disabled={save.isPending || Object.keys(picked).length === 0}
          onClick={() => save.mutate()}
        >
          {save.isPending ? <Spinner /> : null}
          Save matches
        </Button>
      </div>
    </div>
  );
}
