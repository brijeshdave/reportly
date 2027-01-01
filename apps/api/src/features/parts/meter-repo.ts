// Author: Brijesh Dave <https://github.com/brijeshdave>
// The printer's counter: what it last said, and recording what it says now.
//
// Kept apart from `parts-repo` because the counter is the *device's* fact. A
// cartridge has no count of its own — it moves between machines — so a tour's
// pages are the difference between two readings of one printer, and the printer's
// own output is the series. Both are read from here.
import type { MeterSource as SharedSource } from "@reportly/shared";
import { and, asc, desc, eq, gte, isNull, lte, sql, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { correctReading } from "@/core/counter.js";
import { db } from "@/core/db/index.js";
import { deviceMeterReadings, partPlacements, users } from "@/core/db/schema.js";

const corrector = alias(users, "corrector");

export type MeterSource = SharedSource;

export interface MeterReading {
  id: string;
  deviceId: string;
  pages: number;
  readAt: Date;
  source: MeterSource;
  setFrom: number | null;
  placementId: string | null;
  note: string | null;
  readBy: string | null;
  /** Joined, because a history nobody is named in is hard to follow up. */
  readByName: string | null;
  createdAt: Date;
  correctedByName: string | null;
  correctedAt: Date | null;
}

export interface NewReading {
  companyId: string;
  deviceId: string;
  pages: number;
  readAt?: Date;
  source: MeterSource;
  /** The day this could be the counter for. Taken only if the day has none yet. */
  logDay?: string | null;
  placementId?: string | null;
  note?: string | null;
  readBy?: string | null;
}

/**
 * The most recent reading for a printer, or null if it has never been read.
 *
 * "Most recent" is by `readAt` and then by insertion, not by the highest number:
 * a counter that has been reset legitimately reads lower than it did yesterday,
 * and taking the maximum would hide that forever.
 */
export async function lastReading(
  deviceId: string,
  companyId: string,
): Promise<MeterReading | null> {
  const [row] = await selectReadings()
    .where(
      and(eq(deviceMeterReadings.deviceId, deviceId), eq(deviceMeterReadings.companyId, companyId)),
    )
    .orderBy(desc(deviceMeterReadings.readAt), desc(deviceMeterReadings.createdAt))
    .limit(1);
  return row ? toReading(row) : null;
}

/** Every reading for a printer, oldest first — the series a report is built on. */
export async function readingsFor(
  deviceId: string,
  companyId: string,
  from?: Date,
  to?: Date,
): Promise<MeterReading[]> {
  const rows = await selectReadings()
    .where(
      and(
        eq(deviceMeterReadings.deviceId, deviceId),
        eq(deviceMeterReadings.companyId, companyId),
        from ? gte(deviceMeterReadings.readAt, from) : undefined,
        to ? lte(deviceMeterReadings.readAt, to) : undefined,
      ),
    )
    .orderBy(asc(deviceMeterReadings.readAt), asc(deviceMeterReadings.createdAt));
  return rows.map(toReading);
}

export async function recordReading(input: NewReading): Promise<string> {
  const { logDay, readAt, ...rest } = input;
  // A reset keeps what it replaced, which a later correction would otherwise rewrite.
  const before = rest.source === "reset" ? await lastReading(rest.deviceId, rest.companyId) : null;
  const values = { ...rest, setFrom: before?.pages ?? null, ...(readAt ? { readAt } : {}) };
  if (logDay) {
    // Left to the unique index, so two people typing at once cannot both be the day's.
    const [first] = await db
      .insert(deviceMeterReadings)
      .values({ ...values, logDay })
      .onConflictDoNothing()
      .returning({ id: deviceMeterReadings.id });
    if (first) return first.id;
  }
  const [row] = await db
    .insert(deviceMeterReadings)
    .values(values)
    .returning({ id: deviceMeterReadings.id });
  return row!.id;
}

/** The columns every read of this table wants, with the reader's name joined. */
function selectReadings() {
  return db
    .select({
      id: deviceMeterReadings.id,
      deviceId: deviceMeterReadings.deviceId,
      pages: deviceMeterReadings.pages,
      readAt: deviceMeterReadings.readAt,
      source: deviceMeterReadings.source,
      setFrom: deviceMeterReadings.setFrom,
      placementId: deviceMeterReadings.placementId,
      note: deviceMeterReadings.note,
      readBy: deviceMeterReadings.readBy,
      readByName: users.name,
      createdAt: deviceMeterReadings.createdAt,
      correctedByName: corrector.name,
      correctedAt: deviceMeterReadings.correctedAt,
    })
    .from(deviceMeterReadings)
    .leftJoin(users, eq(users.id, deviceMeterReadings.readBy))
    .leftJoin(corrector, eq(corrector.id, deviceMeterReadings.correctedBy));
}

function toReading(row: Omit<MeterReading, "source"> & { source: string }): MeterReading {
  return { ...row, source: row.source as MeterSource };
}

/** The reading behind one end of a tour, if it is also a day's entry on the print log. */
export async function dayEntryBehind(placementId: string, end: "start" | "end") {
  const column = end === "start" ? partPlacements.startReadingId : partPlacements.endReadingId;
  const [row] = await db
    .select({
      pages: deviceMeterReadings.pages,
      readBy: deviceMeterReadings.readBy,
      createdAt: deviceMeterReadings.createdAt,
    })
    .from(partPlacements)
    .innerJoin(deviceMeterReadings, eq(deviceMeterReadings.id, column))
    .where(and(eq(partPlacements.id, placementId), isNotNull(deviceMeterReadings.logDay)));
  return row ?? null;
}

/**
 * Move the reading behind one end of a tour, so the printer's series, the daily log and
 * any other tour resting on it say the same.
 *
 * `null` drops the reading rather than storing a nought: a reading nobody can recall is
 * no reading, and a zero would be read as a counter that said zero. One that is also the
 * day's entry, or another tour's, is only let go of: it was not this tour's to delete.
 */
export async function correctReadingFor(
  placementId: string,
  end: "start" | "end",
  pages: number | null,
  userId: string,
): Promise<void> {
  const column = end === "start" ? "startReadingId" : "endReadingId";
  const [tour] = await db
    .select({ readingId: partPlacements[column] })
    .from(partPlacements)
    .where(eq(partPlacements.id, placementId));
  if (!tour?.readingId) return;
  if (pages !== null) {
    await correctReading(tour.readingId, pages, userId);
    return;
  }
  await db
    .update(partPlacements)
    .set({ [column]: null })
    .where(eq(partPlacements.id, placementId));
  await db.delete(deviceMeterReadings).where(
    and(
      eq(deviceMeterReadings.id, tour.readingId),
      eq(deviceMeterReadings.placementId, placementId),
      isNull(deviceMeterReadings.logDay),
      sql`NOT EXISTS (SELECT 1 FROM part_placements p
        WHERE ${tour.readingId}::uuid IN (p.start_reading_id, p.end_reading_id))`,
    ),
  );
}

/** Say which reading an end of a tour was taken from. */
export async function linkReading(
  placementId: string,
  end: "start" | "end",
  readingId: string,
): Promise<void> {
  await db
    .update(partPlacements)
    .set(end === "start" ? { startReadingId: readingId } : { endReadingId: readingId })
    .where(eq(partPlacements.id, placementId));
}
