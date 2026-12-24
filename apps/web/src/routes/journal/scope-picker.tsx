// Author: Brijesh Dave <https://github.com/brijeshdave>
// Picking what a report is about.
//
// The halves are picked differently on purpose, because there are different numbers
// of them. Assets and departments are a short list you can look through, so they get
// checkbox dropdowns. Devices may run to thousands, so they get a search box that
// asks the server — the same split that keeps the whole scope model honest.
// Everything here is optional: plenty of work is about nothing in particular.
//
// The person field used to offer Reportly *accounts*, so technicians tagged
// colleagues because that was the only list there was, and nothing recorded who the
// fault actually happened to. It now offers end users, narrowed to the department
// chosen alongside it — see `routes/end-users`.
import { TARGET_KIND_LABELS, type JournalTargetInput, type TargetKind } from "@reportly/shared";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { useRef, useState } from "react";

import { MultiSelect } from "@/components/multi-select.js";
import type { SelectOption } from "@/components/searchable-select.js";
import { Input, Spinner } from "@/components/ui/form.js";
import { Badge } from "@/components/ui/primitives.js";
import { AssetCascadePicker } from "@/components/asset-cascade-picker.js";
import { useDebounced } from "@/hooks/use-debounced.js";
import { deviceHint } from "@/lib/device-hint.js";
import { departmentOptions } from "@/lib/department-options.js";
import { assetOptions as buildAssetOptions, assetsAtSite } from "@/lib/asset-paths.js";
import { fetchAssets, fetchDevices } from "@/services/assets.js";
import { fetchDepartments } from "@/services/departments.js";
import { fetchPickableEndUsers } from "@/services/end-users.js";

/** A chosen target, carrying the label so a chip can be drawn without a lookup. */
export interface ScopeTarget extends JournalTargetInput {
  label: string;
}

export function ScopePicker({
  value,
  onChange,
  disabled = false,
  locationId = null,
}: {
  value: ScopeTarget[];
  onChange: (next: ScopeTarget[]) => void;
  disabled?: boolean;
  /** The report's site. When set, the asset picker only offers assets standing there. */
  locationId?: string | null;
}) {
  const assets = useQuery({ queryKey: ["assets"], queryFn: fetchAssets });
  const departments = useQuery({ queryKey: ["departments"], queryFn: fetchDepartments });

  const allAssets = assets.data ?? [];
  // Once a site is chosen, the picker walks only the assets standing at it (plus any not
  // yet placed anywhere); with no site chosen, the whole tree is offered.
  const scopedAssets = assetsAtSite(allAssets, locationId);

  const idsOf = (kind: TargetKind) => value.filter((t) => t.kind === kind).map((t) => t.id);

  /** Replace one kind's picks wholesale, leaving the other kinds untouched. */
  const setKind = (kind: TargetKind, ids: string[], options: SelectOption[]) => {
    const others = value.filter((t) => t.kind !== kind);
    const picked = ids.map((id) => ({
      kind,
      id,
      label: options.find((o) => o.value === id)?.label ?? id,
    }));
    onChange([...others, ...picked]);
  };

  // The full path, not just the name: every plant has a "Station A", and a picker
  // that shows three identical strings offers no way to choose the right one.
  // Labels are resolved from the full tree so an already-chosen asset at another site
  // still draws its chip; only the *choices* are scoped.
  const assetOptions: SelectOption[] = buildAssetOptions(allAssets)
    .filter((a) => a.status === "active")
    .map((a) => ({ value: a.id, label: a.path }));

  // Name first, ancestors underneath — the control has a second line now, so the
  // path no longer has to be crammed into the label.
  const departmentChoices: SelectOption[] = departmentOptions(
    (departments.data ?? []).map((d) => ({ value: d.id, name: d.name, path: d.path })),
  );

  // Departments are chosen for two reasons at once: they record that a whole
  // department is affected, and they narrow the End user list. The two part company
  // the moment somebody names a person: the choice keeps narrowing the list, but it
  // stops being what the entry is recorded against.
  //
  // So the last known choice is remembered here rather than in state — computed
  // during render, because it is not something the screen reacts to, it is what the
  // previous render knew. State seeded once at mount was wrong for an entry being
  // *edited*: its targets arrive after the first render, so the remembered set was
  // empty, and clearing the last named person dropped the entry's department
  // silently.
  const narrowing = useRef<string[]>([]);
  const namedEndUsers = idsOf("endUser");
  const namesPeople = namedEndUsers.length > 0;
  const departmentTargetIds = idsOf("department");
  if (!namesPeople) narrowing.current = departmentTargetIds;
  const deptValues = namesPeople ? narrowing.current : departmentTargetIds;

  // Narrowed on the server, not in the browser: the whole list is every person the
  // team supports, and a plant has far more of those than it has staff.
  const endUsers = useQuery({
    queryKey: ["end-users", "pickable", [...deptValues].sort()],
    queryFn: () => fetchPickableEndUsers(deptValues),
    enabled: !disabled,
  });

  // The employee number comes along, because two people share a name more often than
  // anybody expects. Same shape as the label the server resolves after saving, so a
  // chip does not change the moment the page is reloaded.
  const endUserOptions: SelectOption[] = (endUsers.data ?? []).map((p) => ({
    value: p.id,
    label: `${p.fullName} (${p.employeeNumber})`,
    ...(p.departmentName ? { hint: p.departmentName } : {}),
  }));

  const chooseDepartments = (ids: string[]) => {
    narrowing.current = ids;
    setKind("department", namesPeople ? [] : ids, departmentChoices);
  };

  /**
   * Naming somebody turns "the whole department" into "these people in it", so the
   * department target steps aside; clearing the last name puts it back.
   *
   * Reported from use: 198 of the 199 entries that named a person also carried the
   * department, so every one of them counted twice — once against the individual and
   * once against everybody around them.
   */
  const chooseEndUsers = (ids: string[]) => {
    const others = value.filter((t) => t.kind !== "endUser" && t.kind !== "department");
    const picked = ids.map((id) => ({
      kind: "endUser" as const,
      id,
      label: endUserOptions.find((o) => o.value === id)?.label ?? id,
    }));
    const departmentTargets =
      ids.length > 0
        ? []
        : narrowing.current.map((id) => ({
            kind: "department" as const,
            id,
            label: departmentChoices.find((o) => o.value === id)?.label ?? id,
          }));
    onChange([...others, ...picked, ...departmentTargets]);
  };

  // The asset chosen most recently — what the device list narrows to.
  const chosenAssets = value.filter((t) => t.kind === "asset");
  const lastAssetId = chosenAssets.length > 0 ? chosenAssets[chosenAssets.length - 1]!.id : null;
  const lastAssetLabel =
    chosenAssets.length > 0 ? chosenAssets[chosenAssets.length - 1]!.label : null;

  return (
    <div className="flex flex-col gap-3">
      {/* Assets get the full width and their own row: the picker walks down the
          tree a level at a time, so it needs room for several dropdowns and for
          chosen paths to wrap rather than be cut off. Departments and people are
          flat lists and still fit side by side below. */}
      <div className="flex w-full flex-col gap-1 text-sm">
        <span className="font-medium">Assets</span>
        <p className="text-xs text-muted-foreground">
          Work down as far as you need and stop — picking a line covers everything on it.
          {locationId ? " Only assets at the chosen site are shown." : ""}
        </p>
        {locationId && scopedAssets.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No assets are placed at this site yet. Set their Site under Assets, or pick the building
            or plant above them — everything beneath it is covered.
          </p>
        ) : (
          <AssetCascadePicker
            assets={scopedAssets}
            value={idsOf("asset")}
            onChange={(ids) => setKind("asset", ids, assetOptions)}
            disabled={disabled}
          />
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Departments</span>
          <p className="text-xs text-muted-foreground">
            {namesPeople
              ? "Narrowing the list of people below. Named people are what this is recorded against."
              : "For work that affects a department as a whole. It also narrows the people below."}
          </p>
          <MultiSelect
            ariaLabel="Departments this report is about"
            options={departmentChoices}
            values={deptValues}
            onChange={chooseDepartments}
            placeholder="None"
            disabled={disabled}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">End users</span>
          <p className="text-xs text-muted-foreground">
            {deptValues.length > 0
              ? "The people in the departments chosen. Naming them records this against them rather than the whole department."
              : "Who it happened to. Choose a department to narrow the list."}
          </p>
          <MultiSelect
            ariaLabel="End users this report is about"
            options={endUserOptions}
            values={namedEndUsers}
            onChange={chooseEndUsers}
            placeholder="None"
            disabled={disabled}
          />
          {endUsers.isLoading ? (
            <span className="text-xs text-muted-foreground">Loading people…</span>
          ) : endUserOptions.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              {deptValues.length > 0
                ? "Nobody is on the end-user list for these departments yet."
                : "No end users yet. They are maintained under People & access → End users."}
            </span>
          ) : null}
        </label>
      </div>

      <DeviceSearch
        chosen={value.filter((t) => t.kind === "device")}
        onAdd={(target) =>
          value.some((t) => t.kind === "device" && t.id === target.id)
            ? undefined
            : onChange([...value, target])
        }
        disabled={disabled}
        // The most recently added asset: after choosing a line, its machines are
        // what you are about to reach for.
        assetId={lastAssetId}
        assetLabel={lastAssetLabel}
        locationId={locationId}
      />

      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((target) => (
            <span
              key={`${target.kind}:${target.id}`}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs"
            >
              <span className="text-muted-foreground">{TARGET_KIND_LABELS[target.kind]}</span>
              {target.label}
              {!disabled ? (
                <button
                  type="button"
                  aria-label={`Remove ${target.label}`}
                  onClick={() =>
                    onChange(value.filter((t) => !(t.kind === target.kind && t.id === target.id)))
                  }
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Nothing picked — that is fine. Some work is not about any particular thing.
        </p>
      )}
    </div>
  );
}

/**
 * Devices are searched, not listed. The query goes to the server on every keystroke
 * past the second, so a registry of thousands costs one small page of results rather
 * than a dropdown nobody can scroll.
 */
/**
 * Devices, narrowed to the asset just picked.
 *
 * Once somebody has said "Line 3", the machines that matter are the ones standing
 * at Line 3 — a handful, worth listing outright. Searching the whole register at
 * that point makes them type a name they can already see on the panel in front of
 * them. With no asset chosen it falls back to search across the company, because
 * a register of thousands cannot be browsed.
 */
function DeviceSearch({
  chosen,
  onAdd,
  disabled,
  assetId,
  assetLabel,
  locationId,
}: {
  chosen: ScopeTarget[];
  onAdd: (target: ScopeTarget) => void;
  disabled: boolean;
  assetId: string | null;
  assetLabel: string | null;
  /** The entry's site. Only its devices are offered, unless somebody asks for more. */
  locationId: string | null;
}) {
  // Kept as the site and asset it was asked for, so choosing another narrows again.
  const [widened, setWidened] = useState<string | null>(null);
  const place = `${locationId ?? ""}:${assetId ?? ""}`;
  const everywhere = widened === place;
  const atAsset = everywhere ? null : assetId;
  const atSite = everywhere ? null : locationId;
  const [term, setTerm] = useState("");
  const typed = useDebounced(term.trim(), 250);
  const searching = typed.length >= 2;
  // Listing an asset's devices needs no search term; searching the whole register
  // does, or the first keystroke would ask for every device in the company.
  const enabled = !disabled && (searching || Boolean(atAsset));

  const results = useQuery({
    queryKey: ["devices", "search", typed, atAsset, atSite],
    queryFn: () =>
      fetchDevices({
        page: 1,
        pageSize: 10,
        sortBy: "name",
        sortDir: "asc",
        filters: [
          ...(atAsset ? [{ field: "assetId", op: "eq" as const, value: atAsset }] : []),
          ...(atSite ? [{ field: "locationId", op: "eq" as const, value: atSite }] : []),
          ...(searching ? [{ field: "search", op: "contains" as const, value: typed }] : []),
          { field: "status", op: "eq" as const, value: "active" },
        ],
      }),
    enabled,
  });

  const chosenIds = new Set(chosen.map((c) => c.id));

  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">Devices</span>
      <p className="text-xs text-muted-foreground">
        {everywhere
          ? "Searching every site."
          : assetLabel
            ? `The machines at ${assetLabel}. Type to narrow them.`
            : atSite
              ? "Only devices at the chosen site are shown."
              : "Pick an asset above to see its machines, or search the whole register."}
      </p>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder={
            assetLabel && !everywhere
              ? `Narrow the list at ${assetLabel}…`
              : "Search by name, type, asset ID, serial or site…"
          }
          className="pl-9"
          disabled={disabled}
        />
      </div>

      {enabled ? (
        <div className="mt-1 rounded-xl border border-border bg-card">
          {results.isLoading ? (
            <div className="p-2">
              <Spinner />
            </div>
          ) : (results.data?.data.length ?? 0) === 0 ? (
            <p className="p-2 text-xs text-muted-foreground">
              {atAsset && !searching
                ? "No devices are registered at this asset."
                : atAsset || atSite
                  ? "No device there matches that."
                  : "No device matches that."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {(results.data?.data ?? []).map((device) => (
                <li key={device.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-50"
                    disabled={chosenIds.has(device.id)}
                    onClick={() =>
                      onAdd({
                        kind: "device",
                        id: device.id,
                        label: device.identifier
                          ? `${device.name} (${device.identifier})`
                          : device.name,
                      })
                    }
                  >
                    <span className="min-w-0">
                      <span className="block">{device.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {deviceHint(device)}
                      </span>
                    </span>
                    {device.assetName ? (
                      <Badge tone="neutral" className="ml-auto">
                        {device.assetName}
                      </Badge>
                    ) : null}
                    {chosenIds.has(device.id) ? (
                      <span className="ml-auto text-xs text-muted-foreground">added</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results.data && results.data.total > results.data.data.length ? (
            <p className="border-t border-border p-2 text-xs text-muted-foreground">
              Showing {results.data.data.length} of {results.data.total}. Type more to narrow them,
              such as the type or the site.
            </p>
          ) : null}
          {atAsset || atSite ? (
            // A device nobody has given a site yet is at none of them, and would
            // otherwise be impossible to name.
            <button
              type="button"
              className="w-full border-t border-border p-2 text-left text-xs font-medium text-primary hover:bg-muted"
              onClick={() => setWidened(place)}
            >
              Not listed? Search every site
            </button>
          ) : null}
        </div>
      ) : null}
    </label>
  );
}
