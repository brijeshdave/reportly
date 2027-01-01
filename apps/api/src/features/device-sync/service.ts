// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync: connect, compare, apply, take back — and the runs made as jobs.
import {
  type AuthContext,
  DEFAULT_SYNC_MAP,
  type DeviceSyncConfig,
  ERROR_CODES,
  type SaveDeviceSync,
  type SnipeOptions,
  type SyncCounts,
  type SyncItem,
  type SyncRun,
  type SyncRunSummary,
  type SyncTargets,
  civilDay,
  deviceSyncConfigSchema,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { enqueueSync } from "@/core/queue/device-sync.js";
import { notify } from "@/core/queue/notifications.js";
import { openSecret, sealSecret } from "@/core/secret-box.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { hourIn, timezoneFor } from "@/core/timezone.js";
import { planSync } from "@/features/device-sync/plan.js";
import * as repo from "@/features/device-sync/repo.js";
import {
  type SnipeAccess,
  fetchAssets,
  fetchOptions,
} from "@/features/device-sync/snipe-client.js";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
/** How long an automatic run leaves somebody's open preview alone. */
const READING_MS = 30 * MINUTE_MS;

const PURPOSE = "device-sync-token";
const NO_COUNTS: SyncCounts = {
  fetched: 0,
  create: 0,
  update: 0,
  unchanged: 0,
  missing: 0,
  skip: 0,
  remove: 0,
  updateOnly: 0,
  unmatched: 0,
};

const invalid = (message: string) => new AppError(400, ERROR_CODES.VALIDATION_ERROR, message);
const conflict = (message: string) => new AppError(409, ERROR_CODES.CONFLICT, message);
const notFound = () => new AppError(404, ERROR_CODES.NOT_FOUND, "Sync run not found");

/** The company, once it is known to use this. 404 when off, as for any module. */
export async function requireDeviceSync(ctx: AuthContext): Promise<string> {
  if (!ctx.companyId) throw invalid("Pick a company first (X-Company-Id)");
  if (!(await isFeatureOn("deviceSync", ctx.companyId))) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Not found");
  }
  // A run covers the whole register. Somebody limited to one site would read, and
  // could change, devices at the others.
  if (ctx.locationIds !== "all") {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      "A sync covers every site, and your account is limited to some of them",
    );
  }
  return ctx.companyId;
}

type Connection = NonNullable<Awaited<ReturnType<typeof repo.getConnection>>>;

function configOf(row: Connection): DeviceSyncConfig {
  const config = deviceSyncConfigSchema.parse({
    ...(row.config as object),
    baseUrl: row.baseUrl,
    tokenSet: openSecret(PURPOSE, row.tokenSealed) !== null,
    running: row.runningSince !== null && Date.now() - +row.runningSince < repo.CLAIM_MS,
    paused: row.pausedAt !== null,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    nextRunAt: null,
    lastError: row.lastError,
  });
  if (config.everyHours === null || config.paused) return config;
  const next = row.lastAutoAt ? +row.lastAutoAt + config.everyHours * HOUR_MS : Date.now();
  return { ...config, nextRunAt: new Date(next).toISOString() };
}

const isScheduled = (config: Pick<DeviceSyncConfig, "dailyHour" | "everyHours">): boolean =>
  config.dailyHour !== null || config.everyHours !== null;

export async function getConfig(companyId: string): Promise<DeviceSyncConfig> {
  const row = await repo.getConnection(companyId);
  if (row) return configOf(row);
  return {
    baseUrl: "",
    tokenSet: false,
    fieldMap: DEFAULT_SYNC_MAP,
    companies: [],
    categories: [],
    updateOnly: [],
    createNew: true,
    newTypesDepartmentId: null,
    missing: "flag",
    dailyHour: null,
    everyHours: null,
    aliases: [],
    running: false,
    paused: false,
    lastCheckedAt: null,
    nextRunAt: null,
    lastError: null,
  };
}

export async function saveConfig(
  companyId: string,
  input: SaveDeviceSync,
): Promise<DeviceSyncConfig> {
  const existing = await repo.getConnection(companyId);
  const { token, baseUrl, ...config } = input;

  if (!token) {
    if (!existing) throw invalid("Paste the API token from Snipe-IT");
    // Pointing a stored token at a new address would hand it to whoever is there.
    if (new URL(existing.baseUrl).origin !== new URL(baseUrl).origin) {
      throw invalid("The address changed, so paste the API token again");
    }
  }

  const lookups = await repo.lookupsFor(companyId);
  const known = {
    typeId: new Set(lookups.types.map((r) => r.id)),
    locationId: new Set(lookups.locations.map((r) => r.id)),
    departmentId: new Set(lookups.departments.map((r) => r.id)),
  };
  if (config.aliases.some((a) => !known[a.target].has(a.targetId))) {
    throw invalid("A name is matched to something that is not in this company");
  }

  if (config.newTypesDepartmentId && !known.departmentId.has(config.newTypesDepartmentId)) {
    throw invalid("The department for new types is not in this company");
  }

  if (config.dailyHour !== null && config.everyHours !== null) {
    throw invalid("Choose a time of day or a number of hours, not both");
  }
  // Only on switching it on. Undoing the first sync must not stop its setup being put right.
  const already = existing !== null && isScheduled(configOf(existing));
  if (isScheduled(config) && !already) await requireFirstSync(companyId);

  await repo.saveConnection(companyId, {
    baseUrl,
    tokenSealed: token ? sealSecret(PURPOSE, token) : existing!.tokenSealed,
    config,
  });
  return getConfig(companyId);
}

/** Nothing runs unread until somebody has read one and applied it. */
async function requireFirstSync(companyId: string): Promise<void> {
  if (!(await repo.newestRun(companyId, { status: "applied" }))) {
    throw invalid("Preview and apply one sync first. After that it can run without a preview.");
  }
}

const busy = () => conflict("A sync is already running. Wait for it to finish, then try again.");

/** Do something only one sync at a time may do. */
async function alone<T>(companyId: string, work: () => Promise<T>): Promise<T> {
  const since = new Date();
  if (!(await repo.claimSync(companyId, since))) {
    // No connection means no place to take, which is a different thing to be told.
    await connected(companyId);
    throw busy();
  }
  try {
    return await work();
  } finally {
    await repo.releaseSync(companyId, since);
  }
}

async function connected(companyId: string): Promise<{
  access: SnipeAccess;
  config: DeviceSyncConfig;
}> {
  const row = await repo.getConnection(companyId);
  if (!row) throw invalid("Connect to Snipe-IT first");
  const token = openSecret(PURPOSE, row.tokenSealed);
  if (!token) throw invalid("The saved API token can no longer be read. Paste it again.");
  return { access: { baseUrl: row.baseUrl, token }, config: configOf(row) };
}

export async function options(companyId: string): Promise<SnipeOptions> {
  return fetchOptions((await connected(companyId)).access);
}

/** What names can be matched to. A type is shown with its department, as names repeat. */
export async function targets(companyId: string): Promise<SyncTargets> {
  const lookups = await repo.lookupsFor(companyId);
  const department = new Map(lookups.departments.map((d) => [d.id, d.name]));
  const sorted = (rows: { id: string; name: string }[]) =>
    rows.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return {
    typeId: sorted(
      lookups.types.map((t) => ({
        id: t.id,
        name: `${t.name} (${department.get(t.departmentId) ?? "?"})`,
      })),
    ),
    locationId: sorted(lookups.locations),
    departmentId: sorted(lookups.departments),
  };
}

async function compare(companyId: string, removeOthers = false) {
  const { access, config } = await connected(companyId);
  const assets = await fetchAssets(access);
  return planSync(assets, await repo.devicesToPlan(companyId), await repo.lookupsFor(companyId), {
    ...config,
    removeOthers,
  });
}

export async function preview(
  companyId: string,
  userId: string,
  removeOthers: boolean,
): Promise<SyncRun> {
  return alone(companyId, async () => {
    const plan = await compare(companyId, removeOthers);
    const id = await repo.insertRun({
      companyId,
      status: "preview",
      trigger: "manual",
      startedBy: userId,
      ...plan,
    });
    return getRun(id, companyId);
  });
}

export async function getRun(id: string, companyId: string): Promise<SyncRun> {
  const run = await repo.getRun(id, companyId);
  if (!run) throw notFound();
  return run;
}

export const listRuns = (companyId: string): Promise<SyncRunSummary[]> => repo.listRuns(companyId);

export async function apply(id: string, companyId: string): Promise<SyncRun> {
  return alone(companyId, async () => {
    const run = await applyRun(id, companyId);
    await repo.noteSync(companyId, { lastCheckedAt: new Date(), lastError: null, pausedAt: null });
    return run;
  });
}

async function applyRun(id: string, companyId: string): Promise<SyncRun> {
  const run = await getRun(id, companyId);
  if (run.status !== "preview") throw conflict("This run has already been dealt with");
  if ((await repo.newestRun(companyId))?.id !== id) {
    throw conflict("There is a newer run. Preview again and apply that one.");
  }
  // The preview was worked out from the setup as it stood. Matches saved since are not
  // in it, and applying it anyway looks exactly like the matching having failed.
  const connection = await repo.getConnection(companyId);
  if (!connection || connection.updatedAt > new Date(run.createdAt)) {
    throw conflict("The setup or the matches have changed since this preview. Preview again.");
  }
  const { newTypesDepartmentId } = await getConfig(companyId);
  if (!(await repo.applyRun(id, companyId, newTypesDepartmentId)))
    throw conflict("This run has already been dealt with");
  return getRun(id, companyId);
}

export async function restore(id: string, companyId: string): Promise<repo.RestoreResult> {
  return alone(companyId, async () => {
    const result = await restoreRun(id, companyId);
    // Snipe-IT still says the same, so the next automatic run would put it all back.
    if (isScheduled(await getConfig(companyId))) {
      await repo.noteSync(companyId, { pausedAt: new Date() });
    }
    return result;
  });
}

async function restoreRun(id: string, companyId: string): Promise<repo.RestoreResult> {
  const run = await getRun(id, companyId);
  if (run.status !== "applied") throw conflict("Only a run that was applied can be undone");
  // Newest first: an older one's "before" may be a value a later run has built on.
  if ((await repo.newestRun(companyId, { status: "applied" }))?.id !== id) {
    throw conflict("A later sync has been applied since. Undo that one first.");
  }
  const result = await repo.restoreRun(id, companyId);
  if (!result) throw conflict("Only a run that was applied can be undone");
  return result;
}

/** More than this gone at once is a changed filter, not a clear-out. */
const tooManyMissing = (counts: SyncCounts): boolean =>
  counts.missing > 10 && counts.missing > (counts.fetched + counts.missing) * 0.2;

/** Whether carrying an item out would do anything. */
const isChange = (item: SyncItem): boolean =>
  item.action !== "skip" && (item.changes.length > 0 || item.newlyMatched);

export interface SyncJob {
  companyId: string;
  trigger: "manual" | "schedule";
  userId: string | null;
  /** When the place was taken. The job does nothing if it no longer has it. */
  since: string;
}

/** Take the company's place and queue the work. False when a sync is already running. */
async function start(
  companyId: string,
  trigger: SyncJob["trigger"],
  userId: string | null,
  since: Date,
): Promise<boolean> {
  if (!(await repo.claimSync(companyId, since, trigger === "schedule"))) return false;
  try {
    await enqueueSync({ companyId, trigger, userId, since: since.toISOString() });
  } catch (err) {
    await repo.releaseSync(companyId, since);
    throw err;
  }
  return true;
}

/** Compare and apply in one go, in the background. Nothing is ever removed this way. */
export async function syncNow(companyId: string, userId: string): Promise<DeviceSyncConfig> {
  await connected(companyId);
  await requireFirstSync(companyId);
  if (!(await start(companyId, "manual", userId, new Date()))) throw busy();
  return getConfig(companyId);
}

/** The job itself. */
export async function runSync({ companyId, trigger, userId, since }: SyncJob): Promise<void> {
  const claimed = new Date(since);
  const connection = await repo.getConnection(companyId);
  // Cut off and run again by the queue, or so late that another has taken over.
  if (!connection?.runningSince || +connection.runningSince !== +claimed) return;
  const automatic = trigger === "schedule";
  try {
    const last = await repo.newestRun(companyId, { status: "applied" });
    const plan = await compare(companyId);
    const { counts } = plan;
    if (tooManyMissing(counts)) {
      throw invalid(
        `${counts.missing} devices are no longer in Snipe-IT. That is too many to apply without somebody looking. Preview a sync to see them.`,
      );
    }
    // Kept only when it says something new. Every few hours, the rest would bury the
    // runs that did something, and stand in the way of undoing the last of them.
    const news =
      plan.items.some(isChange) ||
      counts.unmatched !== last?.counts.unmatched ||
      counts.missing !== last?.counts.missing;
    if (news) {
      const id = await repo.insertRun({
        companyId,
        status: "preview",
        trigger,
        startedBy: userId,
        ...plan,
      });
      await applyRun(id, companyId);
    }
    await repo.noteSync(companyId, {
      lastCheckedAt: new Date(),
      lastError: null,
      ...(automatic ? {} : { pausedAt: null }),
    });
    if (automatic && counts.unmatched > (last?.counts.unmatched ?? 0)) {
      await notify({
        type: "device-sync.unmatched",
        companyId,
        actorUserId: null,
        title: `${counts.unmatched} devices have names Reportly does not have`,
        body: "Match them once on the Snipe-IT sync page and later syncs will follow.",
        link: "/device-sync",
      });
    }
  } catch (err) {
    const message = err instanceof AppError ? err.message : "Something went wrong.";
    logger.error({ err, feature: "device-sync", companyId, trigger }, "Device sync failed");
    if (automatic) {
      await repo.noteSync(companyId, { lastError: message });
      // Said once. It is tried again at every interval, and a Snipe-IT that is down
      // for the weekend is one piece of news.
      if (connection.lastError !== null) return;
    }
    await repo.insertRun({
      companyId,
      status: "failed",
      trigger,
      startedBy: userId,
      counts: NO_COUNTS,
      items: [],
      names: [],
      error: message,
    });
    if (automatic) {
      await notify({
        type: "device-sync.failed",
        companyId,
        actorUserId: null,
        title: "The Snipe-IT sync failed",
        body: message,
        link: "/device-sync",
      });
    }
  } finally {
    await repo.releaseSync(companyId, claimed);
  }
}

async function isDue(row: Connection, now: Date): Promise<boolean> {
  const { dailyHour, everyHours } = configOf(row);
  if (everyHours !== null) {
    // A minute's grace: the clock that asks is never exactly on time, and a second too
    // early would otherwise cost another five minutes at every run.
    return !row.lastAutoAt || +now - +row.lastAutoAt >= everyHours * HOUR_MS - MINUTE_MS;
  }
  if (dailyHour === null) return false;
  const timeZone = await timezoneFor(row.companyId);
  // At or after, so a server that was down at the hour still gets to it.
  if (hourIn(timeZone, now) < dailyHour) return false;
  return !row.lastAutoAt || civilDay(row.lastAutoAt, timeZone) !== civilDay(now, timeZone);
}

/** Somebody is reading a preview, which a newer run would stop them applying. */
async function isBeingRead(companyId: string, now: Date): Promise<boolean> {
  const newest = await repo.newestRun(companyId);
  return (
    newest?.status === "preview" &&
    newest.trigger === "manual" &&
    +now - Date.parse(newest.createdAt) < READING_MS
  );
}

/** Start a sync for every company that is due one. */
export async function startDueSyncs(now = new Date()): Promise<{ started: number }> {
  let started = 0;
  for (const row of await repo.listConnections()) {
    if (row.pausedAt || !(await isDue(row, now))) continue;
    if (!(await isFeatureOn("deviceSync", row.companyId))) continue;
    if (await isBeingRead(row.companyId, now)) continue;
    if (await start(row.companyId, "schedule", null, now)) started += 1;
  }
  return { started };
}
