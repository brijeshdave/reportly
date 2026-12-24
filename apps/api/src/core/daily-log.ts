// Author: Brijesh Dave <https://github.com/brijeshdave>
// When a daily log is expected and when to chase it, for every feature that has one.
import {
  type AuthContext,
  DEFAULT_DAILY_LOG,
  type DailyLogSettings,
  ERROR_CODES,
  LOG_BACKFILL_DAYS,
  type Permission,
  can,
  dailyLogSettingsSchema,
  daysApart,
  isoWeekday,
} from "@reportly/shared";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";

import { db } from "@/core/db/index.js";
import { dailyLogSettings } from "@/core/db/schema.js";
import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { hourIn, timezoneFor, todayFor } from "@/core/timezone.js";

export type DailyLog = "print" | "storage";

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

/** Whether this person may enter readings for a day, and change one already there. */
export function logRights(
  ctx: AuthContext,
  day: string,
  today: string,
  needs: { log: Permission; correct: Permission },
) {
  const correct = can(ctx, needs.correct);
  const log = can(ctx, needs.log);
  return {
    open: day <= today && (correct || (log && daysApart(day, today) <= LOG_BACKFILL_DAYS)),
    // Your own slip, the day you made it. After that it has been read by others.
    editable: (readBy: string | null) => correct || (log && day === today && readBy === ctx.userId),
  };
}

export function assertDayOpen(may: { open: boolean }): void {
  if (may.open) return;
  throw new AppError(
    403,
    ERROR_CODES.FORBIDDEN,
    `Only somebody who may correct readings can fill in a day more than ${LOG_BACKFILL_DAYS} days ago`,
  );
}

/** Everybody's view, for work no person asked for. */
export const systemContext = (companyId: string): AuthContext =>
  ({ companyId, isSuperadmin: true, locationIds: "all" }) as unknown as AuthContext;
