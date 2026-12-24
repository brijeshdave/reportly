// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync: connect, compare, apply, take back — and the daily run.
import {
  type AuthContext,
  DEFAULT_SYNC_MAP,
  type DeviceSyncConfig,
  ERROR_CODES,
  type SaveDeviceSync,
  type SnipeOptions,
  type SyncCounts,
  type SyncRun,
  type SyncRunSummary,
  type SyncTargets,
  civilDay,
  deviceSyncConfigSchema,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { notify } from "@/core/queue/notifications.js";
import { openSecret, sealSecret } from "@/core/secret-box.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { timezoneFor } from "@/core/timezone.js";
import { planSync } from "@/features/device-sync/plan.js";
import * as repo from "@/features/device-sync/repo.js";
import {
  type SnipeAccess,
  fetchAssets,
  fetchOptions,
} from "@/features/device-sync/snipe-client.js";

const PURPOSE = "device-sync-token";
const NO_COUNTS: SyncCounts = {
  fetched: 0,
  create: 0,
  update: 0,
  unchanged: 0,
  missing: 0,
  skip: 0,
  remove: 0,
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
  return deviceSyncConfigSchema.parse({
    ...(row.config as object),
    baseUrl: row.baseUrl,
    tokenSet: openSecret(PURPOSE, row.tokenSealed) !== null,
  });
}

export async function getConfig(companyId: string): Promise<DeviceSyncConfig> {
  const row = await repo.getConnection(companyId);
  if (row) return configOf(row);
  return {
    baseUrl: "",
    tokenSet: false,
    fieldMap: DEFAULT_SYNC_MAP,
    companies: [],
    categories: [],
    createNew: true,
    newTypesDepartmentId: null,
    missing: "flag",
    dailyHour: null,
    aliases: [],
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

  if (config.dailyHour !== null && !(await repo.newestRun(companyId, { status: "applied" }))) {
    throw invalid("Preview and apply one sync by hand before switching on the daily one");
  }

  await repo.saveConnection(companyId, {
    baseUrl,
    tokenSealed: token ? sealSecret(PURPOSE, token) : existing!.tokenSealed,
    config,
  });
  return getConfig(companyId);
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

async function compare(
  companyId: string,
  trigger: "manual" | "schedule",
  startedBy: string | null,
  removeOthers = false,
): Promise<string> {
  const { access, config } = await connected(companyId);
  const assets = await fetchAssets(access);
  const plan = planSync(
    assets,
    await repo.devicesToPlan(companyId),
    await repo.lookupsFor(companyId),
    { ...config, removeOthers },
  );
  return repo.insertRun({ companyId, status: "preview", trigger, startedBy, ...plan });
}

export async function preview(
  companyId: string,
  userId: string,
  removeOthers: boolean,
): Promise<SyncRun> {
  return getRun(await compare(companyId, "manual", userId, removeOthers), companyId);
}

export async function getRun(id: string, companyId: string): Promise<SyncRun> {
  const run = await repo.getRun(id, companyId);
  if (!run) throw notFound();
  return run;
}

export const listRuns = (companyId: string): Promise<SyncRunSummary[]> => repo.listRuns(companyId);

export async function apply(id: string, companyId: string): Promise<SyncRun> {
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

async function runScheduled(companyId: string): Promise<void> {
  const last = await repo.newestRun(companyId, { status: "applied" });
  try {
    const runId = await compare(companyId, "schedule", null);
    const { counts } = await getRun(runId, companyId);
    if (tooManyMissing(counts)) {
      throw invalid(
        `${counts.missing} devices are no longer in Snipe-IT. That is too many to apply without somebody looking.`,
      );
    }
    await apply(runId, companyId);
    if (counts.unmatched > (last?.counts.unmatched ?? 0)) {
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
    logger.error({ err, feature: "device-sync", companyId }, "Scheduled device sync failed");
    // Recorded even when nothing was fetched, which is also what stops it being
    // tried again every hour for the rest of the day.
    await repo.insertRun({
      companyId,
      status: "failed",
      trigger: "schedule",
      startedBy: null,
      counts: NO_COUNTS,
      items: [],
      names: [],
      error: message,
    });
    await notify({
      type: "device-sync.failed",
      companyId,
      actorUserId: null,
      title: "The Snipe-IT sync failed",
      body: message,
      link: "/device-sync",
    });
  }
}

/** Run every company whose hour has come and whose sync has not run today. */
export async function runDueSyncs(now = new Date()): Promise<{ ran: number }> {
  let ran = 0;
  for (const row of await repo.listConnections()) {
    const { dailyHour } = configOf(row);
    if (dailyHour === null || !(await isFeatureOn("deviceSync", row.companyId))) continue;
    const timeZone = await timezoneFor(row.companyId);
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now),
    );
    // At or after, so a server that was down at the hour still gets to it.
    if (hour < dailyHour) continue;
    const last = await repo.newestRun(row.companyId, { trigger: "schedule" });
    if (last && civilDay(new Date(last.createdAt), timeZone) === civilDay(now, timeZone)) continue;
    await runScheduled(row.companyId);
    ran += 1;
  }
  return { ran };
}
