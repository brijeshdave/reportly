// Author: Brijesh Dave <https://github.com/brijeshdave>
// Maintenance queue: scheduled housekeeping — the daily log-retention sweep and
// the notification prune. Lazy queue creation keeps DB/Redis untouched when
// merely importing this.
import { Queue, Worker, type Job } from "bullmq";

import { NOTIFICATION_DELIVERY } from "@reportly/shared";

import { logger } from "@/core/logger.js";
import { runLogRetention } from "@/core/logging/retention.js";
import { queueConnection } from "@/core/queue/connection.js";
import { checkQueueHealth } from "@/core/queue/health.js";
import { getSystemSetting } from "@/core/settings/service.js";
import { startDueSyncs } from "@/features/device-sync/service.js";
import { pruneRead } from "@/features/notifications/repo.js";
import { runPrintLogReminders } from "@/features/print-log/service.js";
import { runStorageLogReminders } from "@/features/storage-log/service.js";
import { runIspChecks } from "@/features/isp/service.js";
import { runMemoReminders } from "@/features/memos/service.js";
import { runInactivitySweep } from "@/features/reminders/inactivity.js";
import { pruneReminderMarks, runReminderSweep } from "@/features/reminders/service.js";

export const MAINTENANCE_QUEUE = "maintenance";
export const LOG_RETENTION_JOB = "log-retention";
export const NOTIFICATION_PRUNE_JOB = "notification-prune";
export const DEVICE_SYNC_JOB = "device-sync";
export const DAILY_LOG_JOB = "daily-log-reminders";
export const ISP_JOB = "isp-checks";
export const REMINDER_SWEEP_JOB = "reminder-sweep";
export const QUEUE_HEALTH_JOB = "queue-health";

const DAILY_MS = 24 * 60 * 60 * 1000;

let queue: Queue | null = null;

export function getMaintenanceQueue(): Queue {
  queue ??= new Queue(MAINTENANCE_QUEUE, {
    connection: queueConnection(),
    defaultJobOptions: { removeOnComplete: 20, removeOnFail: 50 },
  });
  return queue;
}

/**
 * Register the repeatable retention sweep. Idempotent: the scheduler is keyed by
 * id, so re-registering on every boot updates the one schedule. See the note in
 * queue/backup.ts — BullMQ 6 replaced `add(..., { repeat })` with job schedulers.
 */
export async function scheduleLogRetention(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    LOG_RETENTION_JOB,
    { every: DAILY_MS },
    {
      name: LOG_RETENTION_JOB,
    },
  );
}

/** Register the daily notification prune, alongside the log sweep. */
export async function scheduleNotificationPrune(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    NOTIFICATION_PRUNE_JOB,
    { every: DAILY_MS },
    {
      name: NOTIFICATION_PRUNE_JOB,
    },
  );
}

/**
 * Delete read notifications past the retention window.
 *
 * Read ones only, and `0` days means never. An inbox that quietly deletes what
 * you have not opened is worse than a long inbox — the point of the bell is that
 * nothing goes missing while you are away.
 */
async function runNotificationPrune(): Promise<{ deleted: number }> {
  const { retentionDays } = await getSystemSetting(NOTIFICATION_DELIVERY);
  if (retentionDays <= 0) return { deleted: 0 };
  const before = new Date(Date.now() - retentionDays * DAILY_MS);
  return { deleted: await pruneRead(before) };
}

/**
 * Register the hourly queue-health check.
 *
 * Hourly rather than daily: "your mail stopped a day ago" is not a useful thing
 * to be told. It runs whatever `QUEUE_ADMIN` is set to — noticing that jobs are
 * failing is not the optional part.
 */
export async function scheduleQueueHealth(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    QUEUE_HEALTH_JOB,
    { every: 60 * 60 * 1000 },
    {
      name: QUEUE_HEALTH_JOB,
    },
  );
}

/**
 * Register the daily reminder sweep.
 *
 * Daily, and deliberately not hourly: these say "due tomorrow" and "overdue",
 * neither of which changes within a day, so a second run could only repeat itself.
 */
export async function scheduleReminderSweep(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    REMINDER_SWEEP_JOB,
    { every: DAILY_MS },
    {
      name: REMINDER_SWEEP_JOB,
    },
  );
}

/**
 * Register the look for a device sync that is due.
 *
 * Every five minutes, so one that had to wait for an open preview or for another sync
 * starts soon after. The sync itself is a job on its own queue.
 */
export async function scheduleDeviceSync(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    DEVICE_SYNC_JOB,
    { pattern: "*/5 * * * *" },
    { name: DEVICE_SYNC_JOB },
  );
}

/** Register the hourly look for daily logs still to be filled in. */
export async function scheduleDailyLogReminders(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    DAILY_LOG_JOB,
    { pattern: "2 * * * *" },
    { name: DAILY_LOG_JOB },
  );
}

/**
 * Register the look over the internet links: yesterday's summary, outages nobody has
 * raised an SR for, and plans about to expire. Every five minutes, because a wait for an
 * SR is counted in minutes.
 */
export async function scheduleIspChecks(): Promise<void> {
  await getMaintenanceQueue().upsertJobScheduler(
    ISP_JOB,
    { pattern: "*/5 * * * *" },
    { name: ISP_JOB },
  );
}

export function createMaintenanceWorker(): Worker {
  return new Worker(
    MAINTENANCE_QUEUE,
    async (job: Job) => {
      if (job.name === LOG_RETENTION_JOB) {
        const result = await runLogRetention();
        logger.info({ feature: "maintenance", ...result }, "Log retention completed");
        return;
      }
      if (job.name === NOTIFICATION_PRUNE_JOB) {
        const result = await runNotificationPrune();
        logger.info({ feature: "maintenance", ...result }, "Notification prune completed");
        return;
      }
      if (job.name === ISP_JOB) {
        const result = await runIspChecks();
        logger.debug({ feature: "maintenance", ...result }, "ISP checks completed");
        return;
      }
      if (job.name === DAILY_LOG_JOB) {
        const print = await runPrintLogReminders();
        const storage = await runStorageLogReminders();
        const memos = await runMemoReminders();
        logger.info(
          { feature: "maintenance", print, storage, memos },
          "Daily log and memo reminders completed",
        );
        return;
      }
      if (job.name === QUEUE_HEALTH_JOB) {
        const result = await checkQueueHealth();
        logger.info({ feature: "maintenance", ...result }, "Queue health check completed");
        return;
      }
      if (job.name === DEVICE_SYNC_JOB) {
        const { started } = await startDueSyncs();
        if (started > 0) logger.info({ feature: "maintenance", started }, "Device syncs started");
        return;
      }
      if (job.name === REMINDER_SWEEP_JOB) {
        const result = await runReminderSweep();
        // Same daily pass, and the same marks table, so a manager cannot be told
        // about the same quiet fortnight fourteen times. Off unless an installation
        // has switched it on.
        const inactive = await runInactivitySweep();
        // Pruned in the same pass: the marks exist only to suppress this job, so
        // there is no other moment at which anybody would think to tidy them.
        const forgotten = await pruneReminderMarks();
        logger.info(
          { feature: "maintenance", ...result, inactive: inactive.sent, forgotten },
          "Reminder sweep completed",
        );
      }
    },
    { connection: queueConnection() },
  );
}

export async function closeMaintenanceQueue(): Promise<void> {
  if (queue) await queue.close();
}
