// Author: Brijesh Dave <https://github.com/brijeshdave>
// Storage log data access: the volumes, and what each held on a day.
import type { AuthContext, CreateVolume, UpdateVolume } from "@reportly/shared";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";

import { db } from "@/core/db/index.js";
import {
  departments,
  devices,
  locations,
  storageReadings,
  storageVolumes,
  users,
} from "@/core/db/schema.js";
import { withLocationsNullable } from "@/core/db/scoped.js";

const volumeColumns = {
  id: storageVolumes.id,
  name: storageVolumes.name,
  capacityGb: storageVolumes.capacityGb,
  unit: storageVolumes.unit,
  warnPercent: storageVolumes.warnPercent,
  criticalPercent: storageVolumes.criticalPercent,
  since: storageVolumes.since,
  deviceId: devices.id,
  deviceName: devices.name,
  assetTag: devices.assetTag,
  locationId: devices.locationId,
  locationName: locations.name,
  departmentId: devices.departmentId,
  departmentName: departments.name,
};

export interface VolumeFilter {
  locationId?: string[];
  departmentId?: string[];
  deviceId?: string[];
}

const oneOf = (column: Parameters<typeof inArray>[0], ids: string[] | undefined) =>
  ids && ids.length > 0 ? inArray(column, ids) : undefined;

/**
 * The volumes at the sites the caller may see.
 *
 * `everRead` adds the ones taken off the log since: their history is still history.
 */
export async function listVolumes(
  ctx: AuthContext,
  companyId: string,
  filter: VolumeFilter = {},
  everRead = false,
) {
  return db
    .select(volumeColumns)
    .from(storageVolumes)
    .innerJoin(devices, eq(devices.id, storageVolumes.deviceId))
    .leftJoin(locations, eq(locations.id, devices.locationId))
    .leftJoin(departments, eq(departments.id, devices.departmentId))
    .where(
      and(
        eq(storageVolumes.companyId, companyId),
        everRead ? undefined : and(isNull(storageVolumes.removedAt), eq(devices.status, "active")),
        withLocationsNullable(ctx, devices.locationId),
        oneOf(devices.locationId, filter.locationId),
        oneOf(devices.departmentId, filter.departmentId),
        oneOf(devices.id, filter.deviceId),
      ),
    )
    .orderBy(asc(locations.name), asc(devices.name), asc(storageVolumes.name));
}
export type VolumeRow = Awaited<ReturnType<typeof listVolumes>>[number];

/** Whether the caller may put a volume on this device. */
export async function deviceIsOurs(
  ctx: AuthContext,
  companyId: string,
  deviceId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      and(
        eq(devices.id, deviceId),
        eq(devices.companyId, companyId),
        eq(devices.status, "active"),
        withLocationsNullable(ctx, devices.locationId),
      ),
    );
  return rows.length > 0;
}

/**
 * Add a volume, or put one back that was taken off, with its history.
 * Null where the device already has one of that name on the log.
 */
export async function addVolume(
  companyId: string,
  since: string,
  volume: CreateVolume,
): Promise<string | null> {
  const [back] = await db
    .update(storageVolumes)
    .set({ ...volume, since, removedAt: null, updatedAt: new Date() })
    .where(
      and(
        eq(storageVolumes.deviceId, volume.deviceId),
        sql`lower(${storageVolumes.name}) = lower(${volume.name})`,
        isNotNull(storageVolumes.removedAt),
      ),
    )
    .returning({ id: storageVolumes.id });
  if (back) return back.id;
  const [added] = await db
    .insert(storageVolumes)
    .values({ ...volume, companyId, since })
    .onConflictDoNothing()
    .returning({ id: storageVolumes.id });
  return added?.id ?? null;
}

/** Whether another volume on the same device, on the log or off it, has this name. */
export async function nameTaken(id: string, deviceId: string, name: string): Promise<boolean> {
  const rows = await db
    .select({ id: storageVolumes.id })
    .from(storageVolumes)
    .where(
      and(
        eq(storageVolumes.deviceId, deviceId),
        sql`lower(${storageVolumes.name}) = lower(${name})`,
        sql`${storageVolumes.id} <> ${id}`,
      ),
    );
  return rows.length > 0;
}

export async function updateVolume(id: string, change: UpdateVolume): Promise<void> {
  await db
    .update(storageVolumes)
    .set({ ...change, updatedAt: new Date() })
    .where(eq(storageVolumes.id, id));
}

export async function removeVolume(id: string): Promise<void> {
  await db.update(storageVolumes).set({ removedAt: new Date() }).where(eq(storageVolumes.id, id));
}

const readingColumns = {
  id: storageReadings.id,
  volumeId: storageReadings.volumeId,
  day: storageReadings.logDay,
  usedGb: storageReadings.usedGb,
  capacityGb: storageReadings.capacityGb,
  note: storageReadings.note,
  readBy: storageReadings.readBy,
  readByName: users.name,
};

/** Each volume's readings in a span, oldest first. */
export async function readingsBetween(volumeIds: string[], from: string, to: string) {
  if (volumeIds.length === 0) return [];
  return db
    .select(readingColumns)
    .from(storageReadings)
    .leftJoin(users, eq(users.id, storageReadings.readBy))
    .where(
      and(
        inArray(storageReadings.volumeId, volumeIds),
        gte(storageReadings.logDay, from),
        lte(storageReadings.logDay, to),
      ),
    )
    .orderBy(asc(storageReadings.logDay));
}
export type ReadingRow = Awaited<ReturnType<typeof readingsBetween>>[number];

/** The last reading of each volume before a day. */
export async function lastBefore(volumeIds: string[], day: string) {
  if (volumeIds.length === 0) return [];
  return db
    .selectDistinctOn([storageReadings.volumeId], {
      volumeId: storageReadings.volumeId,
      day: storageReadings.logDay,
      usedGb: storageReadings.usedGb,
      capacityGb: storageReadings.capacityGb,
    })
    .from(storageReadings)
    .where(and(inArray(storageReadings.volumeId, volumeIds), lt(storageReadings.logDay, day)))
    .orderBy(storageReadings.volumeId, desc(storageReadings.logDay));
}

/** Which of these volumes have been read since a day. */
export async function readAfter(volumeIds: string[], day: string): Promise<Set<string>> {
  if (volumeIds.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ id: storageReadings.volumeId })
    .from(storageReadings)
    .where(and(inArray(storageReadings.volumeId, volumeIds), gt(storageReadings.logDay, day)));
  return new Set(rows.map((r) => r.id));
}

export async function saveReadings(
  companyId: string,
  userId: string,
  day: string,
  entries: { volumeId: string; usedGb: number; capacityGb: number; note: string | null }[],
): Promise<void> {
  await db
    .insert(storageReadings)
    .values(entries.map((e) => ({ ...e, companyId, readBy: userId, logDay: day })))
    .onConflictDoUpdate({
      target: [storageReadings.volumeId, storageReadings.logDay],
      // Who took it and the size it had stay as they were. The audit log says who
      // corrected it.
      set: {
        usedGb: sql`excluded.used_gb`,
        note: sql`excluded.note`,
        updatedAt: new Date(),
      },
    });
}

export async function getReading(id: string, companyId: string): Promise<ReadingRow | null> {
  const [row] = await db
    .select(readingColumns)
    .from(storageReadings)
    .leftJoin(users, eq(users.id, storageReadings.readBy))
    .where(and(eq(storageReadings.id, id), eq(storageReadings.companyId, companyId)));
  return row ?? null;
}

export async function deleteReading(id: string): Promise<void> {
  await db.delete(storageReadings).where(eq(storageReadings.id, id));
}
