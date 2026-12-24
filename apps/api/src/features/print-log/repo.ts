// Author: Brijesh Dave <https://github.com/brijeshdave>
// Print log data access: the printers chosen, their readings by day, the settings.
//
// Readings live in `device_meter_readings` with everything else that ever read the
// counter, so a cartridge swap and a daily round can never disagree about it.
import type { AuthContext, CounterPoint } from "@reportly/shared";
import { type SQL, and, asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/core/db/index.js";
import {
  departments,
  deviceMeterReadings,
  deviceTypes,
  devices,
  locations,
  printLogPrinters,
  users,
} from "@/core/db/schema.js";
import { withLocationsNullable } from "@/core/db/scoped.js";

export interface PrinterRow {
  deviceId: string;
  name: string;
  assetTag: string | null;
  typeName: string | null;
  locationId: string | null;
  locationName: string | null;
  departmentId: string | null;
  departmentName: string | null;
}

const place = {
  deviceId: devices.id,
  name: devices.name,
  assetTag: devices.assetTag,
  typeName: deviceTypes.name,
  locationId: devices.locationId,
  locationName: locations.name,
  departmentId: devices.departmentId,
  departmentName: departments.name,
};

/** The printers being logged, at the sites the caller may see. */
export async function listPrinters(
  ctx: AuthContext,
  companyId: string,
): Promise<(PrinterRow & { since: string })[]> {
  return db
    .select({ ...place, since: printLogPrinters.since })
    .from(printLogPrinters)
    .innerJoin(devices, eq(devices.id, printLogPrinters.deviceId))
    .leftJoin(deviceTypes, eq(deviceTypes.id, devices.typeId))
    .leftJoin(locations, eq(locations.id, devices.locationId))
    .leftJoin(departments, eq(departments.id, devices.departmentId))
    .where(
      and(
        eq(printLogPrinters.companyId, companyId),
        eq(devices.status, "active"),
        withLocationsNullable(ctx, devices.locationId),
      ),
    )
    .orderBy(asc(locations.name), asc(devices.name));
}

/** Add the active devices this names, skipping what is already there. */
export async function addPrinters(
  ctx: AuthContext,
  companyId: string,
  since: string,
  pick: { deviceIds: string[]; typeId?: string },
): Promise<number> {
  const which: SQL | undefined = pick.typeId
    ? eq(devices.typeId, pick.typeId)
    : inArray(devices.id, pick.deviceIds);
  const found = await db
    .select({ deviceId: devices.id })
    .from(devices)
    .where(
      and(
        eq(devices.companyId, companyId),
        eq(devices.status, "active"),
        withLocationsNullable(ctx, devices.locationId),
        which,
      ),
    );
  if (found.length === 0) return 0;
  const added = await db
    .insert(printLogPrinters)
    .values(found.map((d) => ({ ...d, companyId, since })))
    .onConflictDoNothing()
    .returning({ id: printLogPrinters.deviceId });
  return added.length;
}

/** Stop logging one. Its readings stay, and so do the reports about them. */
export async function removePrinter(companyId: string, deviceId: string): Promise<void> {
  await db
    .delete(printLogPrinters)
    .where(and(eq(printLogPrinters.companyId, companyId), eq(printLogPrinters.deviceId, deviceId)));
}

export interface ReadingRow {
  id: string;
  deviceId: string;
  pages: number;
  source: string;
  logDay: string | null;
  readAt: Date;
  note: string | null;
  readBy: string | null;
  readByName: string | null;
}

const readingColumns = {
  id: deviceMeterReadings.id,
  deviceId: deviceMeterReadings.deviceId,
  pages: deviceMeterReadings.pages,
  source: deviceMeterReadings.source,
  logDay: deviceMeterReadings.logDay,
  readAt: deviceMeterReadings.readAt,
  note: deviceMeterReadings.note,
  readBy: deviceMeterReadings.readBy,
  readByName: users.name,
};

const ordered = [asc(deviceMeterReadings.readAt), asc(deviceMeterReadings.createdAt)] as const;

/** What the printers said for one day. */
export async function readingsOn(deviceIds: string[], day: string): Promise<ReadingRow[]> {
  if (deviceIds.length === 0) return [];
  return db
    .select(readingColumns)
    .from(deviceMeterReadings)
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .where(
      and(inArray(deviceMeterReadings.deviceId, deviceIds), eq(deviceMeterReadings.logDay, day)),
    );
}

/** The reading either side of an instant, per printer, leaving one day's own out. */
export async function neighbours(
  deviceIds: string[],
  day: string,
  at: Date,
): Promise<Map<string, { before?: ReadingRow; after?: ReadingRow }>> {
  const result = new Map<string, { before?: ReadingRow; after?: ReadingRow }>();
  if (deviceIds.length === 0) return result;
  const side = async (which: "before" | "after") => {
    // `at` is the day's own reading where there is one, so that a cartridge swapped
    // later the same day is after it and not before.
    const own = sql`COALESCE((SELECT o.read_at FROM device_meter_readings o
      WHERE o.device_id = ${deviceMeterReadings.deviceId} AND o.log_day = ${day}::date), ${at.toISOString()}::timestamptz)`;
    const rows = await db
      .selectDistinctOn([deviceMeterReadings.deviceId], readingColumns)
      .from(deviceMeterReadings)
      .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
      .where(
        and(
          inArray(deviceMeterReadings.deviceId, deviceIds),
          sql`${deviceMeterReadings.logDay} IS DISTINCT FROM ${day}::date`,
          which === "before"
            ? sql`${deviceMeterReadings.readAt} <= ${own}`
            : sql`${deviceMeterReadings.readAt} > ${own}`,
        ),
      )
      .orderBy(
        deviceMeterReadings.deviceId,
        which === "before"
          ? sql`${deviceMeterReadings.readAt} DESC, ${deviceMeterReadings.createdAt} DESC`
          : sql`${deviceMeterReadings.readAt} ASC, ${deviceMeterReadings.createdAt} ASC`,
      );
    for (const row of rows) result.set(row.deviceId, { ...result.get(row.deviceId), [which]: row });
  };
  await side("before");
  await side("after");
  return result;
}

export interface SaveReading {
  deviceId: string;
  pages: number;
  source: "daily" | "reset";
  note: string | null;
}

/** Write a day's readings together: half a sheet saved is a sheet nobody can trust. */
export async function saveReadings(
  companyId: string,
  userId: string,
  day: string,
  readAt: Date,
  entries: SaveReading[],
): Promise<void> {
  await db
    .insert(deviceMeterReadings)
    .values(entries.map((e) => ({ ...e, companyId, readBy: userId, logDay: day, readAt })))
    .onConflictDoUpdate({
      target: [deviceMeterReadings.deviceId, deviceMeterReadings.logDay],
      targetWhere: sql`${deviceMeterReadings.logDay} IS NOT NULL`,
      // Who took it and when stay as they were: a correction is not a new reading,
      // and the audit log says who made it.
      set: {
        pages: sql`excluded.pages`,
        source: sql`excluded.source`,
        note: sql`excluded.note`,
        updatedAt: new Date(),
      },
    });
}

export async function getReading(id: string, companyId: string): Promise<ReadingRow | null> {
  const [row] = await db
    .select(readingColumns)
    .from(deviceMeterReadings)
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .where(
      and(
        eq(deviceMeterReadings.id, id),
        eq(deviceMeterReadings.companyId, companyId),
        sql`${deviceMeterReadings.logDay} IS NOT NULL`,
      ),
    );
  return row ?? null;
}

export async function deleteReading(id: string): Promise<void> {
  await db.delete(deviceMeterReadings).where(eq(deviceMeterReadings.id, id));
}

export interface SeriesFilter {
  locationId?: string[];
  departmentId?: string[];
  deviceId?: string[];
}

export interface Series extends PrinterRow {
  points: (CounterPoint & { note: string | null; readByName: string | null })[];
}

const oneOf = (column: Parameters<typeof inArray>[0], ids: string[] | undefined) =>
  ids && ids.length > 0 ? inArray(column, ids) : undefined;

/**
 * Every reading of each logged printer from the daily one before `from` up to `to`.
 *
 * It starts one daily reading early because the first day's pages are the difference
 * from it. Printers no longer on the list are included: they still printed.
 */
export async function seriesBetween(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: SeriesFilter = {},
): Promise<Series[]> {
  const rows = await db
    .select({ ...place, ...readingColumns })
    .from(deviceMeterReadings)
    .innerJoin(devices, eq(devices.id, deviceMeterReadings.deviceId))
    .leftJoin(deviceTypes, eq(deviceTypes.id, devices.typeId))
    .leftJoin(locations, eq(locations.id, devices.locationId))
    .leftJoin(departments, eq(departments.id, devices.departmentId))
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .where(
      and(
        eq(deviceMeterReadings.companyId, companyId),
        withLocationsNullable(ctx, devices.locationId),
        oneOf(devices.locationId, filter.locationId),
        oneOf(devices.departmentId, filter.departmentId),
        oneOf(devices.id, filter.deviceId),
        sql`${deviceMeterReadings.readAt} >= COALESCE(
          (SELECT max(b.read_at) FROM device_meter_readings b
            WHERE b.device_id = ${devices.id} AND b.log_day < ${from}::date),
          (SELECT min(b.read_at) FROM device_meter_readings b
            WHERE b.device_id = ${devices.id} AND b.log_day >= ${from}::date))`,
        sql`${deviceMeterReadings.readAt} <= (SELECT max(b.read_at) FROM device_meter_readings b
            WHERE b.device_id = ${devices.id} AND b.log_day <= ${to}::date)`,
      ),
    )
    .orderBy(...ordered);

  const byDevice = new Map<string, Series>();
  for (const row of rows) {
    const { deviceId, name, assetTag, typeName } = row;
    const { locationId, locationName, departmentId, departmentName } = row;
    const series = byDevice.get(deviceId) ?? {
      ...{ deviceId, name, assetTag, typeName },
      ...{ locationId, locationName, departmentId, departmentName },
      points: [],
    };
    series.points.push({
      pages: row.pages,
      source: row.source,
      logDay: row.logDay,
      note: row.note,
      readByName: row.readByName,
    });
    byDevice.set(deviceId, series);
  }
  return [...byDevice.values()];
}
