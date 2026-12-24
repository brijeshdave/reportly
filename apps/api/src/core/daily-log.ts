// Author: Brijesh Dave <https://github.com/brijeshdave>
// When a daily log is expected and when to chase it, for every feature that has one.
import {
  DEFAULT_DAILY_LOG,
  type DailyLogSettings,
  dailyLogSettingsSchema,
  isoWeekday,
} from "@reportly/shared";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";

import { db } from "@/core/db/index.js";
import { dailyLogSettings } from "@/core/db/schema.js";
import { logger } from "@/core/logger.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { hourIn, timezoneFor, todayFor } from "@/core/timezone.js";

export type DailyLog = "print";

const row = (companyId: string, log: DailyLog) =>
  and(eq(dailyLogSettings.companyId, companyId), eq(dailyLogSettings.log, log));

export async function getDailyLogSettings(
  companyId: string,
  log: DailyLog,
): Promise<DailyLogSettings> {
  const [found] = await db.select().from(dailyLogSettings).where(row(companyId, log));
  return found ? dailyLogSettingsSchema.parse(found.config) : DEFAULT_DAILY_LOG;
}

export async function saveDailyLogSettings(
  companyId: string,
  log: DailyLog,
  config: DailyLogSettings,
): Promise<DailyLogSettings> {
  await db
    .insert(dailyLogSettings)
    .values({ companyId, log, config })
    .onConflictDoUpdate({
      target: [dailyLogSettings.companyId, dailyLogSettings.log],
      set: { config, updatedAt: new Date() },
    });
  return config;
}

/**
 * Remind every company whose hour has come, once a day at most.
 *
 * `remind` says what is missing and sends it; this only decides whether it is time.
 * The day is claimed before sending, so two workers cannot both send, and a day with
 * nothing missing is claimed too: it is not looked at again an hour later.
 */
export async function runDailyLogReminders(
  log: DailyLog,
  feature: Parameters<typeof isFeatureOn>[0],
  remind: (companyId: string, day: string) => Promise<void>,
  now = new Date(),
): Promise<{ checked: number }> {
  let checked = 0;
  const rows = await db.select().from(dailyLogSettings).where(eq(dailyLogSettings.log, log));
  for (const { companyId, config } of rows) {
    const { days, remindAt } = dailyLogSettingsSchema.parse(config);
    if (remindAt === null || !(await isFeatureOn(feature, companyId))) continue;
    const today = await todayFor(companyId, now);
    if (!days.includes(isoWeekday(today))) continue;
    // At or after, so a server that was down at the hour still gets to it.
    if (hourIn(await timezoneFor(companyId), now) < remindAt) continue;
    const claimed = await db
      .update(dailyLogSettings)
      .set({ remindedOn: today })
      .where(
        and(
          row(companyId, log),
          or(
            isNull(dailyLogSettings.remindedOn),
            lt(dailyLogSettings.remindedOn, sql`${today}::date`),
          ),
        ),
      )
      .returning({ log: dailyLogSettings.log });
    if (claimed.length === 0) continue;
    checked += 1;
    try {
      await remind(companyId, today);
    } catch (err) {
      // One company's failure is not a reason for the next to go unreminded.
      logger.error({ err, feature: log, companyId }, "Daily log reminder failed");
    }
  }
  return { checked };
}
