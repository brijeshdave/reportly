// Author: Brijesh Dave <https://github.com/brijeshdave>
// What a sync would do, worked out without doing any of it.
//
// Pure: assets and devices in, a list of changes out. The preview shows this list
// and applying carries out this list, so the two cannot disagree.
import {
  NEW_TYPE_PREFIX,
  SYNC_TARGETS,
  type DeviceSyncConfig,
  type SyncAlias,
  type SyncChange,
  type SyncCounts,
  type SyncItem,
  type SyncLookup,
  type SyncName,
  type SyncTarget,
} from "@reportly/shared";

import type { SnipeAsset } from "@/features/device-sync/snipe-client.js";

export interface PlanDevice {
  id: string;
  name: string;
  identifier: string | null;
  assetTag: string | null;
  model: string | null;
  typeId: string | null;
  locationId: string | null;
  departmentId: string | null;
  status: string;
  /** Whether any other record names it: a journal entry, a cartridge, a reading. */
  used: boolean;
  /** Whether it has cartridges or counters, or is on the print log. */
  counted: boolean;
  /** Snipe-IT's id, once the two have been matched. */
  externalId: number | null;
}

export interface Named {
  id: string;
  name: string;
}

export interface PlanLookups {
  /** A type belongs to a department, so its name alone may not settle it. */
  types: (Named & { departmentId: string })[];
  locations: Named[];
  departments: Named[];
}

type PlanConfig = Pick<
  DeviceSyncConfig,
  | "fieldMap"
  | "companies"
  | "categories"
  | "updateOnly"
  | "createNew"
  | "missing"
  | "newTypesDepartmentId"
> & { aliases: SyncAlias[]; removeOthers?: boolean };

const norm = (value: string): string => value.trim().replace(/\s+/g, " ").toLowerCase();

const LOOKUP_WORDS: Record<SyncLookup, string> = {
  typeId: "type",
  locationId: "site",
  departmentId: "department",
};

/** Snipe-IT's four status types come down to "in use here" or not. */
function statusFrom(value: string): string | null {
  const type = norm(value);
  if (!type) return null;
  return type === "archived" || type === "undeployable" ? "inactive" : "active";
}

export function planSync(
  assets: SnipeAsset[],
  devices: PlanDevice[],
  lookups: PlanLookups,
  config: PlanConfig,
): { items: SyncItem[]; counts: SyncCounts; names: SyncName[] } {
  const items: SyncItem[] = [];
  let unchanged = 0;

  const labels = new Map<string, string>(
    [...lookups.types, ...lookups.locations, ...lookups.departments].map((r) => [r.id, r.name]),
  );
  const aliases = new Map(
    config.aliases
      .filter((a) => labels.has(a.targetId))
      .map((a) => [`${a.target}:${norm(a.externalName)}`, a.targetId]),
  );
  const byExternal = new Map(
    devices.filter((d) => d.externalId !== null).map((d) => [d.externalId!, d]),
  );
  const byTag = new Map(devices.filter((d) => d.assetTag).map((d) => [norm(d.assetTag!), d]));

  const wantCompany = new Set(config.companies.map(norm));
  const wantCategory = new Set(config.categories.map(norm));
  const inScope = assets.filter(
    (a) =>
      (wantCompany.size === 0 || wantCompany.has(norm(a.fields.company ?? ""))) &&
      (wantCategory.size === 0 || wantCategory.has(norm(a.fields.category ?? ""))),
  );

  const wantUpdateOnly = new Set(config.updateOnly.map(norm));
  /** The types here that the categories named in a set mean. */
  const typesOf = (categories: Set<string>) =>
    new Set([
      ...lookups.types.filter((t) => categories.has(norm(t.name))).map((t) => t.id),
      ...[...categories].flatMap((name) => aliases.get(`typeId:${name}`) ?? []),
    ]);
  const wantedTypes = typesOf(wantCategory);
  const updateOnlyTypes = typesOf(wantUpdateOnly);

  // For the first pairing only: a device whose tag differs but whose serial AND name
  // are both the asset's, and nobody else's on either side.
  const pairKey = (serial: string | null | undefined, name: string | null | undefined) =>
    serial && name ? `${norm(serial)}\n${norm(name)}` : null;
  const once = <T>(rows: T[], keyOf: (row: T) => string | null): Map<string, T | null> => {
    const found = new Map<string, T | null>();
    for (const row of rows) {
      const key = keyOf(row);
      if (key) found.set(key, found.has(key) ? null : row);
    }
    return found;
  };
  const assetPairs = once(inScope, (a) => pairKey(a.fields.serial, a.fields.name));
  const devicePairs = once(devices, (d) => pairKey(d.identifier, d.name));
  const assetTags = new Set(inScope.map((a) => norm(a.fields.asset_tag ?? "")));

  // A device whose asset was left out by the choice above is in Snipe-IT all the same, and
  // one of a type nobody chose is none of this sync's business. Neither is ever missing.
  const scoped = new Set(inScope);
  const leftOut = assets.filter((a) => !scoped.has(a));
  const outIds = new Set(leftOut.map((a) => a.id));
  const outTags = new Set(leftOut.map((a) => norm(a.fields.asset_tag ?? "")).filter(Boolean));
  const outPairs = new Set(leftOut.map((a) => pairKey(a.fields.serial, a.fields.name)));
  const outside = (d: PlanDevice): boolean => {
    if (d.externalId !== null && outIds.has(d.externalId)) return true;
    if (d.assetTag && outTags.has(norm(d.assetTag))) return true;
    const pair = pairKey(d.identifier, d.name);
    if (pair && outPairs.has(pair)) return true;
    return wantCategory.size > 0 && !(d.typeId && wantedTypes.has(d.typeId));
  };

  const names = new Map<string, SyncName>();
  const note = (target: SyncLookup, name: string, matchId: string | null) => {
    const key = `${target}:${norm(name)}`;
    const seen = names.get(key);
    if (seen) seen.devices += 1;
    else names.set(key, { target, name, devices: 1, matchId });
  };

  // Two assets sharing a tag cannot both be the device with that tag.
  const tagCount = new Map<string, number>();
  for (const asset of inScope) {
    const tag = norm(asset.fields.asset_tag ?? "");
    if (tag) tagCount.set(tag, (tagCount.get(tag) ?? 0) + 1);
  }

  const resolve = (
    target: SyncLookup,
    name: string,
    departmentId: string | null,
  ): { id: string } | { problem: string } => {
    const alias = aliases.get(`${target}:${norm(name)}`);
    if (alias) return { id: alias };
    const word = LOOKUP_WORDS[target];
    const rows =
      target === "typeId"
        ? lookups.types
        : target === "locationId"
          ? lookups.locations
          : lookups.departments;
    let found: Named[] = rows.filter((r) => norm(r.name) === norm(name));
    if (target === "typeId" && found.length > 1) {
      found = lookups.types.filter(
        (t) => norm(t.name) === norm(name) && t.departmentId === departmentId,
      );
    }
    if (found.length === 1) return { id: found[0]!.id };
    if (
      target === "typeId" &&
      config.newTypesDepartmentId &&
      !rows.some((r) => norm(r.name) === norm(name))
    ) {
      // Keyed by the normalised name, so "Switch" and "switch " are one new type.
      const id = `${NEW_TYPE_PREFIX}${norm(name)}`;
      if (!labels.has(id)) labels.set(id, name.trim().replace(/\s+/g, " "));
      return { id };
    }
    return {
      problem:
        found.length === 0 && !rows.some((r) => norm(r.name) === norm(name))
          ? `No ${word} here is called "${name}"`
          : `More than one ${word} here is called "${name}"`,
    };
  };

  const seenDevices = new Set<string>();
  /** Tags as they will stand, so no two devices are planned onto one. */
  const tagOwner = new Map<string, string>(
    devices.filter((d) => d.assetTag).map((d) => [d.assetTag!, d.id]),
  );

  for (const asset of inScope) {
    const tag = asset.fields.asset_tag ?? "";
    const label = asset.fields.name || tag || asset.fields.serial || `Asset ${asset.id}`;
    const skip = (problem: string, deviceId: string | null = null) =>
      items.push({
        externalId: asset.id,
        deviceId,
        action: "skip",
        label,
        changes: [],
        newlyMatched: false,
        unmatched: [],
        problems: [problem],
      });

    // The remembered pairing first, then the asset tag, then serial and name together.
    // Never the serial alone: a register can hold one serial on two machines, and
    // guessing would merge them.
    let device = byExternal.get(asset.id);
    if (!device && tag) {
      if ((tagCount.get(norm(tag)) ?? 0) > 1) {
        skip(`Snipe-IT has more than one asset tagged "${tag}"`);
        continue;
      }
      const tagged = byTag.get(norm(tag));
      if (tagged && tagged.externalId !== null) {
        seenDevices.add(tagged.id);
        skip(`"${tag}" already belongs to a device matched to another asset`, tagged.id);
        continue;
      }
      device = tagged;
    }
    if (!device) {
      const key = pairKey(asset.fields.serial, asset.fields.name);
      const same = key && assetPairs.get(key) ? devicePairs.get(key) : null;
      const free =
        same &&
        same.externalId === null &&
        !seenDevices.has(same.id) &&
        // A device whose own tag is in Snipe-IT belongs to that asset, not to this one.
        !(same.assetTag && assetTags.has(norm(same.assetTag)));
      if (free) device = same;
    }
    if (device) seenDevices.add(device.id);
    const updateOnly =
      device?.counted === true || wantUpdateOnly.has(norm(asset.fields.category ?? ""));
    if (!device && updateOnly) {
      skip(`Not in Reportly, and "${asset.fields.category}" is only kept up to date`);
      continue;
    }
    if (!device && !config.createNew) {
      skip("Not in Reportly, and adding new devices is switched off");
      continue;
    }

    const problems: string[] = [];
    const unmatched: SyncItem["unmatched"] = [];
    const changes: SyncChange[] = [];
    const next = new Map<SyncTarget, string | null>();
    // Department before type, because a type's name is read within its department.
    const order: SyncTarget[] = [
      "departmentId",
      ...SYNC_TARGETS.filter((target) => target !== "departmentId"),
    ];
    for (const target of order) {
      if (updateOnly && (target === "typeId" || target === "status")) continue;
      const rule = config.fieldMap[target];
      const current = device ? device[target] : null;
      if (!rule.source || (rule.mode === "fill" && current)) continue;
      const raw = asset.fields[rule.source] ?? "";
      // Nothing there is not an instruction to erase what is here.
      if (!raw) continue;

      let value: string | null = raw;
      if (target === "status") value = statusFrom(raw);
      else if (target === "typeId" || target === "locationId" || target === "departmentId") {
        const department = next.get("departmentId") ?? device?.departmentId ?? null;
        const match = resolve(target, raw, department);
        note(target, raw, "id" in match ? match.id : null);
        if ("problem" in match) {
          problems.push(match.problem);
          unmatched.push({ target, name: raw });
          continue;
        }
        value = match.id;
      }
      if (target === "assetTag" && value) {
        const owner = tagOwner.get(value);
        if (owner && owner !== device?.id) {
          problems.push(`Another device already has the asset ID "${value}"`);
          continue;
        }
      }
      if (value !== null && value !== current) next.set(target, value);
    }
    if (!device && !next.has("name")) next.set("name", label);

    const newTag = next.get("assetTag");
    if (newTag) tagOwner.set(newTag, device?.id ?? `new:${asset.id}`);

    for (const target of SYNC_TARGETS) {
      if (!next.has(target)) continue;
      const before = device ? device[target] : null;
      const after = next.get(target) ?? null;
      changes.push({
        target,
        before,
        after,
        beforeLabel: before === null ? null : (labels.get(before) ?? before),
        afterLabel: after === null ? null : (labels.get(after) ?? after),
      });
    }

    const newlyMatched = device !== undefined && device.externalId === null;
    if (device && changes.length === 0 && problems.length === 0 && !newlyMatched) {
      unchanged += 1;
      continue;
    }
    items.push({
      externalId: asset.id,
      deviceId: device?.id ?? null,
      action: device ? "update" : "create",
      label,
      changes,
      newlyMatched: device === undefined || newlyMatched,
      problems,
      unmatched,
      ...(updateOnly ? { updateOnly } : {}),
    });
  }

  // Only a device that came from there can be missing from there. One typed in by
  // hand was never expected.
  for (const device of devices) {
    if (seenDevices.has(device.id) || outside(device)) continue;
    const updateOnly =
      device.counted || (device.typeId !== null && updateOnlyTypes.has(device.typeId));
    if (device.externalId === null) {
      if (config.removeOthers && !updateOnly) items.push(removal(device, labels));
      continue;
    }
    const retire = !updateOnly && config.missing === "deactivate" && device.status !== "inactive";
    items.push({
      externalId: null,
      deviceId: device.id,
      action: "missing",
      label: device.name,
      newlyMatched: false,
      unmatched: [],
      changes: retire
        ? [
            {
              target: "status",
              before: device.status,
              after: "inactive",
              beforeLabel: device.status,
              afterLabel: "inactive",
            },
          ]
        : [],
      problems: ["No longer in Snipe-IT"],
      ...(updateOnly ? { updateOnly } : {}),
    });
  }

  const count = (action: SyncItem["action"]) => items.filter((i) => i.action === action).length;
  return {
    items,
    names: [...names.values()].sort((a, b) => b.devices - a.devices),
    counts: {
      fetched: inScope.length,
      create: count("create"),
      update: count("update"),
      unchanged,
      missing: count("missing"),
      skip: count("skip"),
      remove: count("remove"),
      updateOnly: items.filter((i) => i.updateOnly).length,
      unmatched: items.filter((i) => i.unmatched.length > 0).length,
    },
  };
}

/** Removing a device that never came from Snipe-IT, or retiring one with history. */
function removal(device: PlanDevice, labels: Map<string, string>): SyncItem {
  const base = {
    externalId: null,
    deviceId: device.id,
    label: device.name,
    newlyMatched: false,
    unmatched: [],
  };
  const read = (value: string | null) => (value === null ? null : (labels.get(value) ?? value));
  if (device.used) {
    return {
      ...base,
      action: "missing",
      changes:
        device.status === "inactive"
          ? []
          : [
              {
                target: "status",
                before: device.status,
                after: "inactive",
                beforeLabel: device.status,
                afterLabel: "inactive",
              },
            ],
      problems: ["Not in Snipe-IT. Kept because it has history here"],
    };
  }
  return {
    ...base,
    action: "remove",
    changes: SYNC_TARGETS.filter((t) => device[t] !== null).map((target) => ({
      target,
      before: device[target],
      after: null,
      beforeLabel: read(device[target]),
      afterLabel: null,
    })),
    problems: [],
  };
}
