// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync storage: the connection, the pairings and the runs — and the one
// transaction that carries a run out, or takes it back.
import { randomUUID } from "node:crypto";

import {
  NEW_TYPE_PREFIX,
  type SyncChange,
  type SyncCounts,
  type SyncItem,
  type SyncName,
  type SyncRun,
  type SyncRunSummary,
  syncCountsSchema,
} from "@reportly/shared";
import { type SQL, and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import { db } from "@/core/db/index.js";
import {
  departments,
  deviceMeterReadings,
  deviceSyncConnections,
  deviceSyncLinks,
  deviceSyncRuns,
  deviceTypes,
  devices,
  downtimeEntries,
  journalTargets,
  locations,
  partModelCompatibility,
  partPlacements,
  printLogPrinters,
  taggables,
  users,
} from "@/core/db/schema.js";
import type { PlanDevice, PlanLookups } from "@/features/device-sync/plan.js";
import { isUniqueViolation } from "@/lib/db-errors.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function getConnection(companyId: string) {
  const [row] = await db
    .select()
    .from(deviceSyncConnections)
    .where(eq(deviceSyncConnections.companyId, companyId));
  return row ?? null;
}

export async function listConnections() {
  return db.select().from(deviceSyncConnections);
}

export async function saveConnection(
  companyId: string,
  values: { baseUrl: string; tokenSealed: string; config: unknown },
): Promise<void> {
  await db
    .insert(deviceSyncConnections)
    .values({ companyId, ...values })
    .onConflictDoUpdate({
      target: deviceSyncConnections.companyId,
      set: { ...values, updatedAt: new Date() },
    });
}

/** A sync that has held its place this long was cut off, and no longer counts. */
export const CLAIM_MS = 30 * 60 * 1000;

/** Take the company's one place for a sync. False when another has it. */
export async function claimSync(
  companyId: string,
  since: Date,
  automatic = false,
): Promise<boolean> {
  const rows = await db
    .update(deviceSyncConnections)
    .set({ runningSince: since, ...(automatic ? { lastAutoAt: since } : {}) })
    .where(
      and(
        eq(deviceSyncConnections.companyId, companyId),
        or(
          isNull(deviceSyncConnections.runningSince),
          lt(deviceSyncConnections.runningSince, new Date(since.getTime() - CLAIM_MS)),
        ),
      ),
    )
    .returning({ companyId: deviceSyncConnections.companyId });
  return rows.length > 0;
}

/** Give the place back, unless somebody else has it by now. */
export async function releaseSync(companyId: string, since: Date): Promise<void> {
  await db
    .update(deviceSyncConnections)
    .set({ runningSince: null })
    .where(
      and(
        eq(deviceSyncConnections.companyId, companyId),
        eq(deviceSyncConnections.runningSince, since),
      ),
    );
}

/**
 * Note how a sync went. `updatedAt` is left alone: it says when the setup changed, and
 * a preview is refused when that is later than the preview.
 */
export async function noteSync(
  companyId: string,
  values: { lastCheckedAt?: Date; lastError?: string | null; pausedAt?: Date | null },
): Promise<void> {
  await db
    .update(deviceSyncConnections)
    .set(values)
    .where(eq(deviceSyncConnections.companyId, companyId));
}

/** Whether any record names the device. Deleting one would take its history along. */
const usedSql = (id: SQL | typeof devices.id) => sql<boolean>`(
  EXISTS (SELECT 1 FROM ${journalTargets} j WHERE j.target_kind = 'device' AND j.target_id = ${id}::text)
  OR EXISTS (SELECT 1 FROM ${downtimeEntries} w WHERE w.target_kind = 'device' AND w.target_id = ${id}::text)
  OR EXISTS (SELECT 1 FROM ${taggables} g WHERE g.owner_type = 'device' AND g.owner_id = ${id})
  OR EXISTS (SELECT 1 FROM ${partPlacements} p WHERE p.device_id = ${id})
  OR EXISTS (SELECT 1 FROM ${deviceMeterReadings} m WHERE m.device_id = ${id})
)`;

/** Whether page counts rest on it, which a sync could break without deleting anything. */
const countedSql = (id: typeof devices.id) => sql<boolean>`(
  EXISTS (SELECT 1 FROM ${partPlacements} p WHERE p.device_id = ${id})
  OR EXISTS (SELECT 1 FROM ${deviceMeterReadings} m WHERE m.device_id = ${id})
  OR EXISTS (SELECT 1 FROM ${printLogPrinters} l WHERE l.device_id = ${id})
)`;

export async function devicesToPlan(companyId: string): Promise<PlanDevice[]> {
  return db
    .select({
      id: devices.id,
      name: devices.name,
      identifier: devices.identifier,
      assetTag: devices.assetTag,
      model: devices.model,
      typeId: devices.typeId,
      locationId: devices.locationId,
      departmentId: devices.departmentId,
      status: devices.status,
      used: usedSql(devices.id),
      counted: countedSql(devices.id),
      externalId: deviceSyncLinks.externalId,
    })
    .from(devices)
    .leftJoin(deviceSyncLinks, eq(deviceSyncLinks.deviceId, devices.id))
    .where(eq(devices.companyId, companyId));
}

export async function lookupsFor(companyId: string): Promise<PlanLookups> {
  const [types, sites, depts] = await Promise.all([
    db
      .select({
        id: deviceTypes.id,
        name: deviceTypes.name,
        departmentId: deviceTypes.departmentId,
      })
      .from(deviceTypes)
      .innerJoin(departments, eq(departments.id, deviceTypes.departmentId))
      .where(eq(departments.companyId, companyId)),
    db
      .select({ id: locations.id, name: locations.name })
      .from(locations)
      .where(eq(locations.companyId, companyId)),
    db
      .select({ id: departments.id, name: departments.name })
      .from(departments)
      .where(eq(departments.companyId, companyId)),
  ]);
  return { types, locations: sites, departments: depts };
}

const summaryColumns = {
  id: deviceSyncRuns.id,
  status: deviceSyncRuns.status,
  trigger: deviceSyncRuns.trigger,
  startedByName: users.name,
  counts: deviceSyncRuns.counts,
  error: deviceSyncRuns.error,
  createdAt: deviceSyncRuns.createdAt,
  appliedAt: deviceSyncRuns.appliedAt,
};

function toSummary(row: {
  id: string;
  status: string;
  trigger: string;
  startedByName: string | null;
  counts: unknown;
  error: string | null;
  createdAt: Date;
  appliedAt: Date | null;
}): SyncRunSummary {
  return {
    ...row,
    status: row.status as SyncRunSummary["status"],
    trigger: row.trigger as SyncRunSummary["trigger"],
    // Parsed, so a run from before a count existed reads as having none of it.
    counts: syncCountsSchema.parse(row.counts),
    createdAt: row.createdAt.toISOString(),
    appliedAt: row.appliedAt?.toISOString() ?? null,
  };
}

export async function insertRun(values: {
  companyId: string;
  status: "preview" | "failed";
  trigger: "manual" | "schedule";
  startedBy: string | null;
  counts: SyncCounts;
  items: SyncItem[];
  names: SyncName[];
  error?: string;
}): Promise<string> {
  const [row] = await db.insert(deviceSyncRuns).values(values).returning({ id: deviceSyncRuns.id });
  return row!.id;
}

export async function listRuns(companyId: string, limit = 30): Promise<SyncRunSummary[]> {
  const rows = await db
    .select(summaryColumns)
    .from(deviceSyncRuns)
    .leftJoin(users, eq(users.id, deviceSyncRuns.startedBy))
    .where(eq(deviceSyncRuns.companyId, companyId))
    .orderBy(desc(deviceSyncRuns.createdAt))
    .limit(limit);
  return rows.map(toSummary);
}

export async function getRun(id: string, companyId: string): Promise<SyncRun | null> {
  const [row] = await db
    .select({ ...summaryColumns, items: deviceSyncRuns.items, names: deviceSyncRuns.names })
    .from(deviceSyncRuns)
    .leftJoin(users, eq(users.id, deviceSyncRuns.startedBy))
    .where(and(eq(deviceSyncRuns.id, id), eq(deviceSyncRuns.companyId, companyId)));
  if (!row) return null;
  const { items, names, ...summary } = row;
  return { ...toSummary(summary), items: items as SyncItem[], names: names as SyncName[] };
}

/** The newest run matching a condition, for "is this the latest" and "was there one". */
export async function newestRun(
  companyId: string,
  where: { status?: string; trigger?: string } = {},
): Promise<SyncRunSummary | null> {
  const conditions: (SQL | undefined)[] = [
    eq(deviceSyncRuns.companyId, companyId),
    where.status ? eq(deviceSyncRuns.status, where.status) : undefined,
    where.trigger ? eq(deviceSyncRuns.trigger, where.trigger) : undefined,
  ];
  const [row] = await db
    .select(summaryColumns)
    .from(deviceSyncRuns)
    .leftJoin(users, eq(users.id, deviceSyncRuns.startedBy))
    .where(and(...conditions))
    .orderBy(desc(deviceSyncRuns.createdAt))
    .limit(1);
  return row ? toSummary(row) : null;
}

/** One sync per company at a time, and nobody applying a run twice. */
async function claim(tx: Tx, id: string, companyId: string, from: string, to: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`device-sync:${companyId}`}))`);
  const [row] = await tx
    .update(deviceSyncRuns)
    .set({
      status: to,
      updatedAt: new Date(),
      ...(to === "applied" ? { appliedAt: new Date() } : {}),
    })
    .where(
      and(
        eq(deviceSyncRuns.id, id),
        eq(deviceSyncRuns.companyId, companyId),
        eq(deviceSyncRuns.status, from),
      ),
    )
    .returning({ items: deviceSyncRuns.items });
  return row ? (row.items as SyncItem[]) : null;
}

type DeviceFields = Partial<Omit<PlanDevice, "id" | "externalId">>;
const fieldsFrom = (changes: SyncChange[], side: "before" | "after"): DeviceFields =>
  Object.fromEntries(changes.map((c) => [c.target, c[side]])) as DeviceFields;

async function lockDevice(tx: Tx, id: string, companyId: string) {
  const [row] = await tx
    .select()
    .from(devices)
    .where(and(eq(devices.id, id), eq(devices.companyId, companyId)))
    .for("update");
  return row ?? null;
}

/** Carry out a previewed run. Null when it was not there to be applied. */
export async function applyRun(
  id: string,
  companyId: string,
  newTypesDepartmentId: string | null,
): Promise<SyncItem[] | null> {
  return db.transaction(async (tx) => {
    const planned = await claim(tx, id, companyId, "preview", "applied");
    if (!planned) return null;
    const items = await createTypes(tx, planned, newTypesDepartmentId);

    const done: SyncItem[] = [];
    let batched = 0;
    for (const [index, item] of items.entries()) {
      if (index < batched) continue;
      if (item.action === "create") {
        const batch = sameAction(items, index);
        const made = await createMany(tx, batch, companyId);
        if (made) {
          done.push(...made);
          batched = index + batch.length;
          continue;
        }
      }
      if (item.action === "skip") {
        done.push({ ...item, applied: false });
        continue;
      }
      try {
        // Its own savepoint: one refused device must not undo the other hundreds.
        done.push(await tx.transaction((step) => applyItem(step, item, companyId)));
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        done.push({
          ...item,
          applied: false,
          problems: [...item.problems, "Another device took that asset ID since the preview"],
        });
      }
    }
    await tx.update(deviceSyncRuns).set({ items: done }).where(eq(deviceSyncRuns.id, id));
    return done;
  });
}

/** A first sync adds thousands, and one at a time takes longer than a proxy will wait. */
const BATCH = 500;

/** The neighbours from `start` with the same action, so the order never changes. */
function sameAction(items: SyncItem[], start: number): SyncItem[] {
  let end = start;
  while (end < items.length && end - start < BATCH && items[end]!.action === items[start]!.action) {
    end += 1;
  }
  return items.slice(start, end);
}

/** Add a batch at once. Null when one is refused, so each is then tried by itself. */
async function createMany(
  tx: Tx,
  items: SyncItem[],
  companyId: string,
): Promise<SyncItem[] | null> {
  const made = items.map((item) => ({ ...item, deviceId: randomUUID(), applied: true }));
  try {
    await tx.transaction(async (step) => {
      await step.insert(devices).values(
        made.map((item) => {
          const fields = fieldsFrom(item.changes, "after");
          return {
            ...fields,
            id: item.deviceId,
            companyId,
            name: fields.name ?? item.label,
            status: fields.status ?? "active",
          };
        }),
      );
      await step.insert(deviceSyncLinks).values(
        made.map((item) => ({
          companyId,
          deviceId: item.deviceId,
          externalId: item.externalId!,
        })),
      );
    });
    return made;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return null;
  }
}

/**
 * Create the types the run needs, and put their ids where their names stood.
 *
 * A new type takes over from the ones its devices are leaving: which cartridges fit,
 * and whether downtime is counted. Both hang off the type, so without this a renamed
 * category would leave every printer refusing its cartridges.
 */
async function createTypes(
  tx: Tx,
  items: SyncItem[],
  departmentId: string | null,
): Promise<SyncItem[]> {
  const wanted = new Map<string, { name: string; replaces: Set<string> }>();
  for (const { changes } of items) {
    const change = changes.find((c) => c.target === "typeId");
    if (!change?.after?.startsWith(NEW_TYPE_PREFIX)) continue;
    const type = wanted.get(change.after) ?? { name: change.afterLabel!, replaces: new Set() };
    if (change.before) type.replaces.add(change.before);
    wanted.set(change.after, type);
  }
  if (wanted.size === 0) return items;
  if (!departmentId) throw new Error("New device types need a department");

  const ids = new Map<string, string>();
  for (const [placeholder, { name, replaces }] of wanted) {
    const [made] = await tx
      .insert(deviceTypes)
      .values({ departmentId, name })
      .onConflictDoNothing()
      .returning({ id: deviceTypes.id });
    if (!made) {
      // Added by somebody since the preview. Theirs, so it is used as it is.
      const [existing] = await tx
        .select({ id: deviceTypes.id })
        .from(deviceTypes)
        .where(and(eq(deviceTypes.departmentId, departmentId), eq(deviceTypes.name, name)));
      ids.set(placeholder, existing!.id);
      continue;
    }
    ids.set(placeholder, made.id);
    if (replaces.size === 0) continue;
    const old = [...replaces];
    await tx.execute(sql`
      INSERT INTO ${partModelCompatibility} (part_model_id, device_type_id)
      SELECT DISTINCT part_model_id, ${made.id}::uuid
        FROM ${partModelCompatibility}
       WHERE ${inArray(partModelCompatibility.deviceTypeId, old)}
      ON CONFLICT DO NOTHING
    `);
    const tracked = await tx
      .select({ id: deviceTypes.id })
      .from(deviceTypes)
      .where(and(inArray(deviceTypes.id, old), eq(deviceTypes.tracksDowntime, true)));
    if (tracked.length > 0) {
      await tx.update(deviceTypes).set({ tracksDowntime: true }).where(eq(deviceTypes.id, made.id));
    }
  }
  return items.map((item) => ({
    ...item,
    changes: item.changes.map((c) =>
      c.after && ids.has(c.after) ? { ...c, after: ids.get(c.after)! } : c,
    ),
  }));
}

async function applyItem(tx: Tx, item: SyncItem, companyId: string): Promise<SyncItem> {
  const fields = fieldsFrom(item.changes, "after");
  if (item.action === "create") {
    const [row] = await tx
      .insert(devices)
      .values({ companyId, name: item.label, ...fields, status: fields.status ?? "active" })
      .returning({ id: devices.id });
    await tx
      .insert(deviceSyncLinks)
      .values({ companyId, deviceId: row!.id, externalId: item.externalId! });
    return { ...item, deviceId: row!.id, applied: true };
  }

  const current = await lockDevice(tx, item.deviceId!, companyId);
  // Somebody edited it after the preview was read. What was approved was a change
  // from the old value, so it is left for the next preview to show.
  if (!current || item.changes.some((c) => current[c.target] !== c.before)) {
    return {
      ...item,
      applied: false,
      problems: [...item.problems, "Changed in Reportly since the preview"],
    };
  }
  if (item.action === "remove") {
    if (await isUsed(tx, current.id)) {
      return {
        ...item,
        applied: false,
        problems: [...item.problems, "Used by another record since the preview"],
      };
    }
    await tx.delete(devices).where(eq(devices.id, current.id));
    return {
      ...item,
      applied: true,
      removed: { assetId: current.assetId, createdAt: current.createdAt.toISOString() },
    };
  }
  if (item.changes.length > 0) {
    await tx
      .update(devices)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(devices.id, current.id));
  }
  if (item.newlyMatched && item.externalId !== null) {
    await tx
      .insert(deviceSyncLinks)
      .values({ companyId, deviceId: current.id, externalId: item.externalId });
  }
  return { ...item, applied: true };
}

export interface RestoreResult {
  restored: number;
  removed: number;
  /** Left alone, because something here has changed or refers to it since. */
  kept: number;
}

/** Take an applied run back, field by field. */
export async function restoreRun(id: string, companyId: string): Promise<RestoreResult | null> {
  return db.transaction(async (tx) => {
    const items = await claim(tx, id, companyId, "applied", "restored");
    if (!items) return null;
    const result: RestoreResult = { restored: 0, removed: 0, kept: 0 };

    // Backwards, so a tag one device gave up is free before it is handed back.
    const backwards = [...items].reverse();
    let batched = 0;
    for (const [index, item] of backwards.entries()) {
      if (index < batched) continue;
      if (item.action === "create") {
        const batch = sameAction(backwards, index);
        batched = index + batch.length;
        const ids = batch.flatMap((i) => (i.applied && i.deviceId ? [i.deviceId] : []));
        if (ids.length === 0) continue;
        const ours = and(eq(devices.companyId, companyId), inArray(devices.id, ids));
        // Locked first, so nothing can start referring to one while it is being removed.
        const there = await tx.select({ id: devices.id }).from(devices).where(ours).for("update");
        const gone = await tx
          .delete(devices)
          .where(and(ours, sql`NOT ${usedSql(devices.id)}`))
          .returning({ id: devices.id });
        result.removed += gone.length;
        result.kept += there.length - gone.length;
        continue;
      }
      if (!item.applied || !item.deviceId) continue;
      if (item.action === "remove") {
        result[(await putBack(tx, item, companyId)) ? "restored" : "kept"] += 1;
        continue;
      }
      const current = await lockDevice(tx, item.deviceId, companyId);
      if (!current) continue;

      // Only a field still holding what the sync wrote. Anything since is somebody's
      // own work, and undoing the sync is not a reason to lose it.
      const back = item.changes.filter((c) => current[c.target] === c.after);
      try {
        await tx.transaction(async (step) => {
          if (back.length > 0) {
            await step
              .update(devices)
              .set({ ...fieldsFrom(back, "before"), updatedAt: new Date() })
              .where(eq(devices.id, current.id));
          }
          if (item.newlyMatched) {
            await step.delete(deviceSyncLinks).where(eq(deviceSyncLinks.deviceId, current.id));
          }
        });
        if (back.length === item.changes.length) result.restored += 1;
        else result.kept += 1;
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        result.kept += 1;
      }
    }
    return result;
  });
}

/** Bring back a removed device under its own id, less anything that has gone since. */
async function putBack(tx: Tx, item: SyncItem, companyId: string): Promise<boolean> {
  const fields = fieldsFrom(item.changes, "before");
  const removed = item.removed!;
  // The type, site, department or asset may have been deleted in the meantime.
  const still = async (table: string, id: string | null | undefined) => {
    if (!id) return null;
    const found = await tx.execute(
      sql`SELECT 1 FROM ${sql.identifier(table)} WHERE id = ${id}::uuid`,
    );
    return found.rows.length > 0 ? id : null;
  };
  const values = {
    ...fields,
    id: item.deviceId!,
    companyId,
    name: fields.name ?? item.label,
    status: fields.status ?? "active",
    typeId: await still("device_types", fields.typeId),
    locationId: await still("locations", fields.locationId),
    departmentId: await still("departments", fields.departmentId),
    assetId: await still("assets", removed.assetId),
    createdAt: new Date(removed.createdAt),
  };
  const rows = await tx
    .insert(devices)
    .values(values)
    .onConflictDoNothing()
    .returning({ id: devices.id });
  return rows.length > 0;
}

async function isUsed(tx: Tx, deviceId: string): Promise<boolean> {
  const found = await tx.execute<{ used: boolean }>(
    sql`SELECT ${usedSql(sql`${deviceId}::uuid`)} AS used`,
  );
  return found.rows[0]?.used ?? true;
}
