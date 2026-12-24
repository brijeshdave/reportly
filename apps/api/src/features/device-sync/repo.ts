// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync storage: the connection, the pairings and the runs — and the one
// transaction that carries a run out, or takes it back.
import {
  type SyncChange,
  type SyncCounts,
  type SyncItem,
  type SyncRun,
  type SyncRunSummary,
} from "@reportly/shared";
import { type SQL, and, desc, eq, sql } from "drizzle-orm";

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
  partPlacements,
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

export async function devicesToPlan(companyId: string): Promise<PlanDevice[]> {
  return db
    .select({
      id: devices.id,
      name: devices.name,
      identifier: devices.identifier,
      assetTag: devices.assetTag,
      typeId: devices.typeId,
      locationId: devices.locationId,
      departmentId: devices.departmentId,
      status: devices.status,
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
    counts: row.counts as SyncCounts,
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
    .select({ ...summaryColumns, items: deviceSyncRuns.items })
    .from(deviceSyncRuns)
    .leftJoin(users, eq(users.id, deviceSyncRuns.startedBy))
    .where(and(eq(deviceSyncRuns.id, id), eq(deviceSyncRuns.companyId, companyId)));
  if (!row) return null;
  const { items, ...summary } = row;
  return { ...toSummary(summary), items: items as SyncItem[] };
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
export async function applyRun(id: string, companyId: string): Promise<SyncItem[] | null> {
  return db.transaction(async (tx) => {
    const items = await claim(tx, id, companyId, "preview", "applied");
    if (!items) return null;

    const done: SyncItem[] = [];
    for (const item of items) {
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
    for (const item of [...items].reverse()) {
      if (!item.applied || !item.deviceId) continue;
      const current = await lockDevice(tx, item.deviceId, companyId);
      if (!current) continue;

      if (item.action === "create") {
        if (await isUsed(tx, current.id)) {
          result.kept += 1;
          continue;
        }
        await tx.delete(devices).where(eq(devices.id, current.id));
        result.removed += 1;
        continue;
      }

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

/** Whether any record names the device. Deleting one would take its history along. */
async function isUsed(tx: Tx, deviceId: string): Promise<boolean> {
  const found = await tx.execute<{ used: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM ${journalTargets} WHERE target_kind = 'device' AND target_id = ${deviceId})
        OR EXISTS (SELECT 1 FROM ${downtimeEntries} WHERE target_kind = 'device' AND target_id = ${deviceId})
        OR EXISTS (SELECT 1 FROM ${partPlacements} WHERE device_id = ${deviceId}::uuid)
        OR EXISTS (SELECT 1 FROM ${deviceMeterReadings} WHERE device_id = ${deviceId}::uuid) AS used
  `);
  return found.rows[0]?.used ?? true;
}
