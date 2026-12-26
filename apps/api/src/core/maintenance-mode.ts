// Author: Brijesh Dave <https://github.com/brijeshdave>
// Whether the app is closed for maintenance, and holding background work while it is.
//
// Kept in Redis and never in the database: a restore replaces the database, and would
// put back whatever the backup said about this. (`core/queue/maintenance.ts` is a
// different thing: the queue that does the daily housekeeping.)
import { ERROR_CODES, type Maintenance } from "@reportly/shared";
import type { Worker } from "bullmq";

import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { redis } from "@/core/redis.js";

const STATE = "maintenance-mode:state";
const RESTORING = "maintenance-mode:restoring";
/** A restore that dies with the process stops being "running" after this long. */
const RESTORING_TTL_SECONDS = 60;
const LOOK_EVERY_MS = 5_000;
/** How long a restore waits for jobs that are already under way. */
const SETTLE_MS = 60_000;

export interface StoredMaintenance {
  startsAt: string;
  expectedEnd: string | null;
  message: string | null;
  reason: Maintenance["reason"];
}

interface Known {
  stored: StoredMaintenance | null;
  restoring: boolean;
}

/** The last answer Redis gave, for when it gives none: a blip must not open a closed app. */
let known: Known = { stored: null, restoring: false };

async function look(): Promise<Known> {
  try {
    const [state, restoring] = await redis.mget(STATE, RESTORING);
    known = {
      stored: state ? (JSON.parse(state) as StoredMaintenance) : null,
      restoring: Boolean(restoring),
    };
  } catch (err) {
    logger.warn({ err, feature: "maintenance-mode" }, "Could not read maintenance mode");
  }
  return known;
}

export async function maintenance(now = new Date()): Promise<Maintenance> {
  const { stored, restoring } = await look();
  if (!stored) {
    return {
      phase: restoring ? "on" : "off",
      startsInSeconds: 0,
      startsAt: null,
      expectedEnd: null,
      message: null,
      reason: restoring ? "restore" : "planned",
      restoring,
    };
  }
  const left = Math.ceil((Date.parse(stored.startsAt) - now.getTime()) / 1000);
  return {
    phase: left > 0 && !restoring ? "planned" : "on",
    startsInSeconds: Math.max(0, left),
    ...stored,
    restoring,
  };
}

export async function setMaintenance(state: StoredMaintenance): Promise<void> {
  await redis.set(STATE, JSON.stringify(state));
  await holdOrRelease();
}

export async function endMaintenance(): Promise<void> {
  await redis.del(STATE);
  await holdOrRelease();
}

export const closedError = (state: Maintenance): AppError =>
  new AppError(
    503,
    ERROR_CODES.MAINTENANCE,
    state.restoring
      ? "The database is being restored. Nothing can be used until it is done."
      : "Reportly is closed for maintenance.",
    state,
  );

/** Refuse while the database is being replaced, before anything reads it. */
export async function assertNotRestoring(): Promise<void> {
  const state = await maintenance();
  if (state.restoring) throw closedError(state);
}

/* ------------------------------ background work ----------------------------- */

const workers = new Set<Worker>();
const waiting: (() => void)[] = [];

async function holdOrRelease(): Promise<void> {
  const closed = (await maintenance()).phase === "on";
  for (const worker of workers) {
    if (closed && !worker.isPaused()) await worker.pause(true);
    else if (!closed && worker.isPaused()) worker.resume();
  }
  if (!closed) for (const start of waiting.splice(0)) start();
}

/**
 * Stop this worker taking jobs while the app is closed.
 *
 * Its jobs wait in the queue rather than being lost, so reminders and messages go out
 * when maintenance ends.
 */
export async function holdDuringMaintenance(worker: Worker): Promise<void> {
  workers.add(worker);
  await holdOrRelease();
}

/** Do this now, or as soon as the app opens. */
export async function whenOpen(start: () => void): Promise<void> {
  waiting.push(start);
  await holdOrRelease();
}

/** Keep looking, because a planned one starts by the clock and the CLI is another process. */
export function watchMaintenance(): () => void {
  const timer = setInterval(() => {
    void holdOrRelease().catch((err: unknown) =>
      logger.error({ err, feature: "maintenance-mode" }, "Could not hold background work"),
    );
  }, LOOK_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/** Pause every worker and wait for the job each is on. */
async function settle(): Promise<void> {
  const done = Promise.all([...workers].map((w) => w.pause())).then(() => true);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), SETTLE_MS);
  });
  if (!(await Promise.race([done, late]))) {
    logger.warn({ feature: "maintenance-mode" }, "Restoring with a background job still running");
  }
  clearTimeout(timer);
}

/**
 * Replace the database with the app closed.
 *
 * Closed at once, with no warning, and left closed whether it worked or not: somebody
 * should look at what came back before everybody else does.
 */
export async function whileRestoring<T>(work: () => Promise<T>): Promise<T> {
  const { stored } = await look();
  const now = new Date();
  const already = stored !== null && Date.parse(stored.startsAt) <= now.getTime();
  // Not caught: with no way to close the app, there is no restore.
  await redis.set(
    STATE,
    JSON.stringify(
      already
        ? stored
        : {
            startsAt: now.toISOString(),
            expectedEnd: stored?.expectedEnd ?? null,
            message: stored?.message ?? null,
            reason: "restore",
          },
    ),
  );
  const mark = () => redis.set(RESTORING, "1", "EX", RESTORING_TTL_SECONDS);
  await mark();
  const beat = setInterval(
    () => void mark().catch(() => undefined),
    (RESTORING_TTL_SECONDS * 1000) / 3,
  );
  try {
    await settle();
    return await work();
  } finally {
    clearInterval(beat);
    await redis.del(RESTORING);
  }
}
