// Author: Brijesh Dave <https://github.com/brijeshdave>
// Print log data access: the printers chosen, their readings by day, the settings.
//
// Readings live in `device_meter_readings` with everything else that ever read the
// counter, so a cartridge swap and a daily round can never disagree about it.
import type { AuthContext, CounterPoint } from "@reportly/shared";
import {
  type SQL,
  and,
  asc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  or,
  sql,
  desc,
  isNull,
  lte,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { db } from "@/core/db/index.js";
import {
  departments,
  departmentUsers,
  deviceMeterReadings,
  deviceTypes,
  devices,
  locationManagers,
  locations,
  partPlacements,
  printLogPrinters,
  users,
} from "@/core/db/schema.js";
import { withLocationsNullable } from "@/core/db/scoped.js";
import { toursFollow } from "@/core/counter.js";

const corrector = alias(users, "corrector");

export interface PrinterRow {
  deviceId: string;
  name: string;
  assetTag: string | null;
  identifier: string | null;
  model: string | null;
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
  identifier: devices.identifier,
  model: devices.model,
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
  setFrom: number | null;
  logDay: string | null;
  readAt: Date;
  note: string | null;
  readBy: string | null;
  readByName: string | null;
  createdAt: Date;
  correctedByName: string | null;
  correctedAt: Date | null;
}

const readingColumns = {
  id: deviceMeterReadings.id,
  deviceId: deviceMeterReadings.deviceId,
  pages: deviceMeterReadings.pages,
  source: deviceMeterReadings.source,
  setFrom: deviceMeterReadings.setFrom,
  logDay: deviceMeterReadings.logDay,
  readAt: deviceMeterReadings.readAt,
  note: deviceMeterReadings.note,
  readBy: deviceMeterReadings.readBy,
  readByName: users.name,
  createdAt: deviceMeterReadings.createdAt,
  correctedByName: corrector.name,
  correctedAt: deviceMeterReadings.correctedAt,
};

const ordered = [asc(deviceMeterReadings.readAt), asc(deviceMeterReadings.createdAt)] as const;

/** What the printers said for one day. */
export async function readingsOn(deviceIds: string[], day: string): Promise<ReadingRow[]> {
  if (deviceIds.length === 0) return [];
  return db
    .select(readingColumns)
    .from(deviceMeterReadings)
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy))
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
      .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy))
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
  setFrom: number | null;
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
  await db.transaction(async (tx) => {
    const written = await tx
      .insert(deviceMeterReadings)
      .values(entries.map((e) => ({ ...e, companyId, readBy: userId, logDay: day, readAt })))
      .onConflictDoUpdate({
        target: [deviceMeterReadings.deviceId, deviceMeterReadings.logDay],
        targetWhere: sql`${deviceMeterReadings.logDay} IS NOT NULL`,
        // Who took it and when stay as they were: a correction is not a new reading.
        set: {
          pages: sql`excluded.pages`,
          // One typed at a cartridge change is still that after its number is put right.
          source: sql`CASE WHEN excluded.source = 'reset' OR device_meter_readings.source = 'reset'
            THEN excluded.source ELSE device_meter_readings.source END`,
          setFrom: sql`excluded.set_from`,
          note: sql`excluded.note`,
          correctedBy: userId,
          correctedAt: new Date(),
          updatedAt: new Date(),
        },
        setWhere: or(
          ne(deviceMeterReadings.pages, sql`excluded.pages`),
          sql`device_meter_readings.note IS DISTINCT FROM excluded.note`,
          sql`(device_meter_readings.source = 'reset') <> (excluded.source = 'reset')`,
        ),
      })
      .returning({ id: deviceMeterReadings.id });
    await toursFollow(
      tx,
      written.map((w) => w.id),
    );
  });
}

/** The last time each counter was set rather than read, between two moments. */
export async function resetsBetween(
  deviceIds: string[],
  from: Date,
  to: Date,
): Promise<ReadingRow[]> {
  if (deviceIds.length === 0) return [];
  return db
    .selectDistinctOn([deviceMeterReadings.deviceId], readingColumns)
    .from(deviceMeterReadings)
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy))
    .where(
      and(
        inArray(deviceMeterReadings.deviceId, deviceIds),
        eq(deviceMeterReadings.source, "reset"),
        gte(deviceMeterReadings.readAt, from),
        lte(deviceMeterReadings.readAt, to),
      ),
    )
    .orderBy(
      deviceMeterReadings.deviceId,
      desc(deviceMeterReadings.readAt),
      desc(deviceMeterReadings.createdAt),
    );
}

/**
 * Start a printer's counter again from the number given, and return what it said before.
 *
 * It is the day's entry if the day has none. Otherwise it stands beside it, so what was
 * read that morning is still there to see.
 */
export async function setCounter(
  companyId: string,
  userId: string,
  deviceId: string,
  day: string,
  pages: number,
  note: string | null,
): Promise<number | null> {
  return db.transaction(async (tx) => {
    // One at a time for a printer, so two people setting it do not both say "from" the same.
    await tx.select({ id: devices.id }).from(devices).where(eq(devices.id, deviceId)).for("update");
    const [last] = await tx
      .select({ pages: deviceMeterReadings.pages })
      .from(deviceMeterReadings)
      .where(eq(deviceMeterReadings.deviceId, deviceId))
      .orderBy(desc(deviceMeterReadings.readAt), desc(deviceMeterReadings.createdAt))
      .limit(1);
    const from = last?.pages ?? null;
    const values = {
      ...{ companyId, deviceId, pages, note, readBy: userId, readAt: new Date() },
      ...{ source: "reset", setFrom: from },
    };
    const [first] = await tx
      .insert(deviceMeterReadings)
      .values({ ...values, logDay: day })
      .onConflictDoNothing()
      .returning({ id: deviceMeterReadings.id });
    if (!first) await tx.insert(deviceMeterReadings).values(values);
    // A cartridge in the printer now was counted from the old number. Its end would be
    // from the new one, and the difference between them is not pages.
    if (from !== null && from !== pages) {
      await tx
        .update(partPlacements)
        .set({ meterStart: null, startReadingId: null, updatedAt: new Date() })
        .where(and(eq(partPlacements.deviceId, deviceId), isNull(partPlacements.removedAt)));
    }
    return from;
  });
}

/** Whether a cartridge's page count rests on this reading. */
export async function restsOnReading(id: string): Promise<boolean> {
  const [tour] = await db
    .select({ id: partPlacements.id })
    .from(partPlacements)
    .where(or(eq(partPlacements.startReadingId, id), eq(partPlacements.endReadingId, id)))
    .limit(1);
  return tour !== undefined;
}

export async function getReading(id: string, companyId: string): Promise<ReadingRow | null> {
  const [row] = await db
    .select(readingColumns)
    .from(deviceMeterReadings)
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy))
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
    .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy))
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
    const { deviceId, name, assetTag, identifier, model, typeName } = row;
    const { locationId, locationName, departmentId, departmentName } = row;
    const series = byDevice.get(deviceId) ?? {
      ...{ deviceId, name, assetTag, identifier, model, typeName },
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

export interface EntryRow extends PrinterRow, Omit<ReadingRow, "deviceId"> {
  /** What the printer said the time before, however that was read. */
  before: number | null;
}

/** Every counter typed in a span, wherever it was typed, oldest first. */
export async function entriesBetween(
  ctx: AuthContext,
  companyId: string,
  from: Date,
  until: Date,
  filter: SeriesFilter = {},
): Promise<EntryRow[]> {
  return (
    db
      .select({
        ...readingColumns,
        ...place,
        before: sql<number | null>`(SELECT b.pages FROM device_meter_readings b
        WHERE b.device_id = device_meter_readings.device_id
          AND (b.read_at, b.created_at) < (device_meter_readings.read_at, device_meter_readings.created_at)
        ORDER BY b.read_at DESC, b.created_at DESC LIMIT 1)`,
      })
      .from(deviceMeterReadings)
      .innerJoin(devices, eq(devices.id, deviceMeterReadings.deviceId))
      .leftJoin(deviceTypes, eq(deviceTypes.id, devices.typeId))
      .leftJoin(locations, eq(locations.id, devices.locationId))
      .leftJoin(departments, eq(departments.id, devices.departmentId))
      .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
      .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy))
      .where(
        and(
          eq(deviceMeterReadings.companyId, companyId),
          gte(deviceMeterReadings.readAt, from),
          lt(deviceMeterReadings.readAt, until),
          withLocationsNullable(ctx, devices.locationId),
          oneOf(devices.locationId, filter.locationId),
          oneOf(devices.departmentId, filter.departmentId),
          oneOf(devices.id, filter.deviceId),
        ),
      )
      // Counters saved together share their moment, so the name settles the order.
      .orderBy(...ordered, asc(devices.name), asc(deviceMeterReadings.id))
  );
}

/** Active managers of a company's sites. */
export function siteManagers(companyId: string) {
  return db
    .select({ locationId: locationManagers.locationId, userId: locationManagers.userId })
    .from(locationManagers)
    .innerJoin(locations, eq(locations.id, locationManagers.locationId))
    .innerJoin(users, eq(users.id, locationManagers.userId))
    .where(and(eq(locations.companyId, companyId), eq(users.status, "active")));
}

export async function headsOf(companyId: string, departmentId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: departmentUsers.userId })
    .from(departmentUsers)
    .innerJoin(departments, eq(departments.id, departmentUsers.departmentId))
    .innerJoin(users, eq(users.id, departmentUsers.userId))
    .where(
      and(
        eq(departments.companyId, companyId),
        eq(departments.id, departmentId),
        eq(departmentUsers.rank, "hod"),
        eq(users.status, "active"),
      ),
    );
  return rows.map((r) => r.userId);
}

export async function isDepartmentOf(companyId: string, id: string): Promise<boolean> {
  const rows = await db
    .select({ id: departments.id })
    .from(departments)
    .where(and(eq(departments.companyId, companyId), eq(departments.id, id)));
  return rows.length > 0;
}
