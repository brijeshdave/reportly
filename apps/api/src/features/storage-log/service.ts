// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily storage log: the volumes, the sheet, and what the readings add up to.
import {
  type AuthContext,
  type CreateVolume,
  ERROR_CODES,
  type FieldErrors,
  PERMISSIONS,
  type SaveStorageSheet,
  type StorageSheet,
  type StorageSummary,
  type StorageUsage,
  type StorageVolume,
  type UpdateVolume,
  addDays,
  daysApart,
  daysToFull,
  expectedDays,
  formatStorage,
  percentUsed,
  storageGrowth,
  storageLevel,
} from "@reportly/shared";

import {
  assertDayOpen,
  getDailyLogSettings,
  logRights,
  runDailyLogReminders,
  systemContext,
} from "@/core/daily-log.js";
import { AppError } from "@/core/errors.js";
import { notify } from "@/core/queue/notifications.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { todayFor } from "@/core/timezone.js";
import * as repo from "@/features/storage-log/repo.js";

const invalid = (message: string, fields?: FieldErrors) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, undefined, fields);
const notFound = (message = "Not found") => new AppError(404, ERROR_CODES.NOT_FOUND, message);
const nameTaken = () => invalid("Check the name.", { name: "This device already has one." });

/** The caller's company, if it uses the storage log. Off reads as not there at all. */
export async function requireStorageLog(ctx: AuthContext): Promise<string> {
  if (!ctx.companyId) throw invalid("Pick a company first (X-Company-Id)");
  if (!(await isFeatureOn("storageLog", ctx.companyId))) throw notFound();
  return ctx.companyId;
}

const asVolume = (row: repo.VolumeRow) => row as repo.VolumeRow & StorageVolume;

export async function volumes(ctx: AuthContext, companyId: string): Promise<StorageVolume[]> {
  return (await repo.listVolumes(ctx, companyId)).map(asVolume);
}

/** One of the caller's own volumes, so a site they cannot see stays out of reach. */
async function volume(ctx: AuthContext, companyId: string, id: string): Promise<StorageVolume> {
  const found = (await volumes(ctx, companyId)).find((v) => v.id === id);
  if (!found) throw notFound("Volume not found");
  return found;
}

export async function addVolume(
  ctx: AuthContext,
  companyId: string,
  input: CreateVolume,
): Promise<StorageVolume> {
  if (!(await repo.deviceIsOurs(ctx, companyId, input.deviceId))) {
    throw invalid("Choose another device.", { deviceId: "Device not found." });
  }
  const id = await repo.addVolume(companyId, await todayFor(companyId), input);
  if (!id) throw nameTaken();
  return volume(ctx, companyId, id);
}

/** Readings keep the size they were taken at, so a bigger volume changes no history. */
export async function updateVolume(
  ctx: AuthContext,
  companyId: string,
  id: string,
  change: UpdateVolume,
): Promise<StorageVolume> {
  const before = await volume(ctx, companyId, id);
  if (await repo.nameTaken(id, before.deviceId, change.name)) throw nameTaken();
  await repo.updateVolume(id, change);
  return volume(ctx, companyId, id);
}

export async function removeVolume(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<StorageVolume> {
  const found = await volume(ctx, companyId, id);
  await repo.removeVolume(id);
  return found;
}

const rights = (ctx: AuthContext, day: string, today: string) =>
  logRights(ctx, day, today, {
    log: PERMISSIONS.STORAGE_LOG_LOG,
    correct: PERMISSIONS.STORAGE_LOG_CORRECT,
  });

export async function sheet(
  ctx: AuthContext,
  companyId: string,
  requested: string | undefined,
): Promise<StorageSheet> {
  const today = await todayFor(companyId);
  const day = requested ?? today;
  if (day > today) throw invalid("That day has not happened yet.");
  const list = await volumes(ctx, companyId);
  const ids = list.map((v) => v.id);
  const readings = new Map((await repo.readingsBetween(ids, day, day)).map((r) => [r.volumeId, r]));
  const before = new Map((await repo.lastBefore(ids, day)).map((r) => [r.volumeId, r]));
  const may = rights(ctx, day, today);
  return {
    day,
    today,
    open: may.open,
    rows: list.map((v) => {
      const reading = readings.get(v.id);
      return {
        ...v,
        previous: before.get(v.id) ?? null,
        reading: reading
          ? { ...reading, editable: may.open && may.editable(reading.readBy) }
          : null,
      };
    }),
  };
}

/** Save a day's figures, all of them or none, naming each volume that is refused. */
export async function saveSheet(
  ctx: AuthContext,
  companyId: string,
  day: string,
  entries: Required<SaveStorageSheet["entries"][number]>[],
): Promise<StorageSheet> {
  const today = await todayFor(companyId);
  if (day > today) throw invalid("That day has not happened yet.");
  const may = rights(ctx, day, today);
  assertDayOpen(may);

  const known = new Map((await volumes(ctx, companyId)).map((v) => [v.id, v]));
  const ids = entries.map((e) => e.volumeId);
  if (new Set(ids).size !== ids.length) throw invalid("A volume is in the list twice.");
  const existing = new Map((await repo.readingsBetween(ids, day, day)).map((r) => [r.volumeId, r]));
  // A correction is measured against the size the volume had when it was read.
  const sizeOf = (id: string) => existing.get(id)?.capacityGb ?? known.get(id)!.capacityGb;

  const problems: FieldErrors = {};
  for (const { volumeId, usedGb } of entries) {
    const current = existing.get(volumeId);
    if (!known.has(volumeId)) {
      problems[volumeId] = "This volume is not on the log.";
    } else if (current && !may.editable(current.readBy)) {
      problems[volumeId] =
        "Already recorded. Only somebody who may correct readings can change it.";
    } else if (usedGb > sizeOf(volumeId)) {
      problems[volumeId] =
        `More than the volume's ${formatStorage(sizeOf(volumeId))}. ` +
        "If it was made bigger, change its size on the Setup tab first.";
    }
  }
  if (Object.keys(problems).length > 0) {
    throw invalid("Nothing was saved. Some figures need another look.", problems);
  }

  const before = new Map((await repo.lastBefore(ids, day)).map((r) => [r.volumeId, r]));
  const later = await repo.readAfter(ids, day);
  await repo.saveReadings(
    companyId,
    ctx.userId,
    day,
    entries.map((e) => ({ ...e, capacityGb: sizeOf(e.volumeId), note: e.note || null })),
  );

  for (const { volumeId, usedGb } of entries) {
    // Only the latest reading says how full it is now.
    if (later.has(volumeId)) continue;
    const v = known.get(volumeId)!;
    const was = existing.get(volumeId) ?? before.get(volumeId);
    await warnIfCrossed(ctx, companyId, v, was, { usedGb, capacityGb: sizeOf(volumeId) });
  }
  return sheet(ctx, companyId, day);
}

const RANK = { ok: 0, warning: 1, critical: 2 };
interface Held {
  usedGb: number;
  capacityGb: number;
}

/** Say so when a volume goes up a level, and not again every day it stays there. */
async function warnIfCrossed(
  ctx: AuthContext,
  companyId: string,
  v: StorageVolume,
  was: Held | undefined,
  now: Held,
): Promise<void> {
  const levelOf = (held: Held) => storageLevel(percentUsed(held.usedGb, held.capacityGb), v);
  const level = levelOf(now);
  if (RANK[level] <= RANK[was ? levelOf(was) : "ok"]) return;
  const percent = Math.floor(percentUsed(now.usedGb, now.capacityGb));
  await notify({
    type: "storage-log.threshold",
    companyId,
    actorUserId: ctx.userId,
    title: `${v.deviceName} ${v.name} is ${percent}% full`,
    body: `${formatStorage(now.usedGb)} of ${formatStorage(now.capacityGb)} used, past its ${level} limit of ${level === "critical" ? v.criticalPercent : v.warnPercent}%.`,
    link: "/storage-log?tab=trends",
  });
}

export async function removeReading(ctx: AuthContext, companyId: string, id: string) {
  const reading = await repo.getReading(id, companyId);
  const mine = await repo.listVolumes(ctx, companyId);
  if (!reading || !mine.some((v) => v.id === reading.volumeId)) throw notFound("Reading not found");
  await repo.deleteReading(id);
  return { volumeId: reading.volumeId, day: reading.day, usedGb: reading.usedGb };
}

export interface VolumeHistory extends repo.VolumeRow {
  readings: repo.ReadingRow[];
}

/** Every volume read in a span, with its readings, whether or not it is still logged. */
export async function history(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.VolumeFilter = {},
): Promise<VolumeHistory[]> {
  const list = await repo.listVolumes(ctx, companyId, filter, true);
  const byVolume = new Map<string, repo.ReadingRow[]>();
  for (const reading of await repo.readingsBetween(
    list.map((v) => v.id),
    from,
    to,
  )) {
    byVolume.set(reading.volumeId, [...(byVolume.get(reading.volumeId) ?? []), reading]);
  }
  return list.flatMap((v) => {
    const readings = byVolume.get(v.id);
    return readings ? [{ ...v, readings }] : [];
  });
}

/** Where a volume stands at its last reading in the span, and where it is heading. */
export function usageOf(v: VolumeHistory): StorageUsage {
  const last = v.readings.at(-1)!;
  const percent = percentUsed(last.usedGb, last.capacityGb);
  const perDayGb = storageGrowth(v.readings);
  return {
    id: v.id,
    name: v.name,
    deviceName: v.deviceName,
    locationName: v.locationName,
    day: last.day,
    usedGb: last.usedGb,
    capacityGb: last.capacityGb,
    percent,
    level: storageLevel(percent, v),
    perDayGb,
    daysLeft: daysToFull(last.usedGb, last.capacityGb, perDayGb),
    points: v.readings.map((r) => ({
      day: r.day,
      usedGb: r.usedGb,
      percent: percentUsed(r.usedGb, r.capacityGb),
    })),
  };
}

/** Days a volume was expected to be read and was not. Today is not over, so never counts. */
export async function missed(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.VolumeFilter = {},
): Promise<(repo.VolumeRow & { day: string })[]> {
  const { days } = await getDailyLogSettings(companyId, "storage");
  const yesterday = addDays(await todayFor(companyId), -1);
  const until = to < yesterday ? to : yesterday;
  const list = await repo.listVolumes(ctx, companyId, filter);
  const ids = list.map((v) => v.id);
  const done = new Set(
    (await repo.readingsBetween(ids, from, to)).map((r) => `${r.volumeId}:${r.day}`),
  );
  return list.flatMap((v) =>
    expectedDays(v.since > from ? v.since : from, until, days)
      .filter((day) => !done.has(`${v.id}:${day}`))
      .map((day) => ({ ...v, day })),
  );
}

export async function summary(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.VolumeFilter,
): Promise<StorageSummary> {
  if (from > to) throw invalid("The first day is after the last.");
  if (daysApart(from, to) > 366) throw invalid("Choose a year or less.");
  const read = await history(ctx, companyId, from, to, filter);
  const usage = read.map(usageOf).sort((a, b) => b.percent - a.percent);
  return {
    volumes: usage,
    usedGb: usage.reduce((sum, v) => sum + v.usedGb, 0),
    capacityGb: usage.reduce((sum, v) => sum + v.capacityGb, 0),
    readings: read.reduce((sum, v) => sum + v.readings.length, 0),
    missed: (await missed(ctx, companyId, from, to, filter)).length,
  };
}

/** Tell the people who read them which volumes are still to do today. */
async function remind(companyId: string, day: string): Promise<void> {
  const list = await repo.listVolumes(systemContext(companyId), companyId);
  const ids = list.map((v) => v.id);
  const read = new Set((await repo.readingsBetween(ids, day, day)).map((r) => r.volumeId));
  const left = list.filter((v) => !read.has(v.id)).map((v) => `${v.deviceName} ${v.name}`);
  if (left.length === 0) return;
  const named = left.slice(0, 5).join(", ");
  await notify({
    type: "storage-log.missing",
    companyId,
    actorUserId: null,
    title:
      left.length === 1
        ? `${left[0]} has no storage figure for today`
        : `${left.length} volumes have no storage figure for today`,
    body: left.length > 5 ? `${named} and ${left.length - 5} more.` : named,
    link: "/storage-log",
  });
}

export const runStorageLogReminders = (now?: Date) =>
  runDailyLogReminders("storage", "storageLog", remind, now);
