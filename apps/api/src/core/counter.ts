// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the print log and the cartridge module both rely on about a printer's counter:
// one reading a day is enough, and a corrected one is corrected everywhere.
import { ERROR_CODES, PERMISSIONS, type AuthContext, can, civilDay } from "@reportly/shared";
import { eq, inArray, sql } from "drizzle-orm";

import { getPrintLogSettings } from "@/core/daily-log.js";
import { db } from "@/core/db/index.js";
import { deviceMeterReadings, partPlacements, printLogPrinters } from "@/core/db/schema.js";
import { AppError } from "@/core/errors.js";
import { endOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";

type Db = Pick<typeof db, "update" | "execute">;

export const MAY_NOT_RESET =
  "Only somebody allowed to reset counters can say it started again. Ask a print log administrator.";

/** Saying a counter started again rewrites what every later page count means. */
export function assertMayReset(ctx: AuthContext, field: string): void {
  if (can(ctx, PERMISSIONS.DEVICE_METER_RESET)) return;
  throw new AppError(403, ERROR_CODES.FORBIDDEN, MAY_NOT_RESET, undefined, {
    [field]: MAY_NOT_RESET,
  });
}

/**
 * Who may still change a counter on the daily log: whoever typed it, for as long as the
 * company allows, and after that only somebody who may correct readings. Asked wherever
 * one can be changed, because a day's counter is one entry however it is reached.
 */
export async function counterRights(ctx: AuthContext, companyId: string, now = new Date()) {
  const correct = can(ctx, PERMISSIONS.PRINT_LOG_CORRECT);
  const { editMinutes } = await getPrintLogSettings(companyId);
  const timeZone = await timezoneFor(companyId);
  const until = (typedAt: Date): Date =>
    editMinutes === null
      ? endOfDayIn(civilDay(typedAt, timeZone), timeZone)
      : new Date(typedAt.getTime() + editMinutes * 60_000);
  return {
    correct,
    until,
    mayChange: (entry: { readBy: string | null; createdAt: Date }) =>
      correct || (entry.readBy === ctx.userId && now < until(entry.createdAt)),
  };
}

export const COUNTER_LOCKED =
  "This counter can no longer be changed. Ask somebody who may correct readings.";

/** Whether an instant falls on the company's today. */
export async function isToday(companyId: string, at: Date): Promise<boolean> {
  return civilDay(at, await timezoneFor(companyId)) === (await todayFor(companyId));
}

/** The day a counter typed now can stand for: today, if the printer is on the daily log. */
export async function dayToFill(companyId: string, deviceId: string): Promise<string | null> {
  const [logged] = await db
    .select({ deviceId: printLogPrinters.deviceId })
    .from(printLogPrinters)
    .where(eq(printLogPrinters.deviceId, deviceId));
  return logged ? todayFor(companyId) : null;
}

/** Give the tours resting on these readings the number they now say. */
export async function toursFollow(on: Db, readingIds: string[]): Promise<void> {
  if (readingIds.length === 0) return;
  for (const [link, column] of [
    [partPlacements.startReadingId, "meterStart"],
    [partPlacements.endReadingId, "meterEnd"],
  ] as const) {
    await on
      .update(partPlacements)
      .set({
        [column]: sql`(SELECT r.pages FROM device_meter_readings r WHERE r.id = ${sql.identifier(link.name)})`,
        updatedAt: new Date(),
      })
      .where(inArray(link, readingIds));
  }
}

/** Correct what one reading says, saying who did, and everything that rests on it. */
export async function correctReading(id: string, pages: number, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(deviceMeterReadings)
      .set({ pages, correctedBy: userId, correctedAt: new Date(), updatedAt: new Date() })
      .where(eq(deviceMeterReadings.id, id));
    await toursFollow(tx, [id]);
  });
}
