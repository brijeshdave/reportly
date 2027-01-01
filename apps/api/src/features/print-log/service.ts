// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily printer log: the sheet, what may be written on it, and its figures.
import {
  type AuthContext,
  type DayPrints,
  ERROR_CODES,
  type FieldErrors,
  type LoggedPrinter,
  type MeterSource,
  PERMISSIONS,
  type Permission,
  type PrintLogSettings,
  type PrintSheet,
  type PrintSummary,
  type SavePrintSheet,
  addDays,
  can,
  civilDay,
  daysApart,
  expectedDays,
  printsByDay,
} from "@reportly/shared";

import {
  assertDayOpen,
  getDailyLogSettings,
  getPrintLogSettings,
  logRights,
  runDailyLogReminders,
  saveDailyLogSettings,
  systemContext,
} from "@/core/daily-log.js";
import { buildAuthContext } from "@/core/auth/context.js";
import { COUNTER_LOCKED, MAY_NOT_RESET, counterRights } from "@/core/counter.js";
import { AppError } from "@/core/errors.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { endOfDayIn, startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import { notify } from "@/core/queue/notifications.js";
import { holdersOfPermissionAnywhere } from "@/features/notifications/audience-repo.js";
import * as repo from "@/features/print-log/repo.js";

const invalid = (message: string, fields?: FieldErrors) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, undefined, fields);

/** The caller's company, if it uses the print log. Off reads as not there at all. */
export async function requirePrintLog(ctx: AuthContext): Promise<string> {
  if (!ctx.companyId) throw invalid("Pick a company first (X-Company-Id)");
  if (!(await isFeatureOn("printLog", ctx.companyId))) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Not found");
  }
  return ctx.companyId;
}

export async function printers(ctx: AuthContext, companyId: string): Promise<LoggedPrinter[]> {
  return repo.listPrinters(ctx, companyId);
}

export async function addPrinters(
  ctx: AuthContext,
  companyId: string,
  pick: { deviceIds: string[]; typeId?: string },
): Promise<number> {
  return repo.addPrinters(ctx, companyId, await todayFor(companyId), pick);
}

export async function removePrinter(
  ctx: AuthContext,
  companyId: string,
  deviceId: string,
): Promise<void> {
  // Looked up through the caller's own list, so a site they cannot see stays theirs.
  const mine = await repo.listPrinters(ctx, companyId);
  if (!mine.some((p) => p.deviceId === deviceId)) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "That printer is not being logged");
  }
  await repo.removePrinter(companyId, deviceId);
}

async function rights(ctx: AuthContext, companyId: string, day: string, today: string) {
  const { open } = logRights(ctx, day, today, {
    log: PERMISSIONS.PRINT_LOG_LOG,
    correct: PERMISSIONS.PRINT_LOG_CORRECT,
  });
  return { open, ...(await counterRights(ctx, companyId)) };
}

/** When a reading for this day was taken: now, or the end of a day being filled in. */
async function momentFor(companyId: string, day: string, today: string): Promise<Date> {
  return day === today ? new Date() : endOfDayIn(day, await timezoneFor(companyId));
}

export async function sheet(
  ctx: AuthContext,
  companyId: string,
  requested: string | undefined,
): Promise<PrintSheet> {
  const today = await todayFor(companyId);
  const day = requested ?? today;
  if (day > today) throw invalid("That day has not happened yet.");
  const list = await repo.listPrinters(ctx, companyId);
  const ids = list.map((p) => p.deviceId);
  const readings = new Map((await repo.readingsOn(ids, day)).map((r) => [r.deviceId, r]));
  const around = await repo.neighbours(ids, day, await momentFor(companyId, day, today));
  const timeZone = await timezoneFor(companyId);
  const may = await rights(ctx, companyId, day, today);
  const sets = new Map(
    (await repo.resetsBetween(ids, startOfDayIn(day, timeZone), endOfDayIn(day, timeZone))).map(
      (r) => [r.deviceId, r],
    ),
  );
  return {
    day,
    today,
    open: may.open,
    rows: list.map((printer) => {
      const reading = readings.get(printer.deviceId);
      const before = around.get(printer.deviceId)?.before;
      const set = sets.get(printer.deviceId);
      return {
        ...printer,
        counterSet: set
          ? {
              from: set.setFrom,
              to: set.pages,
              byName: set.readByName,
              at: set.createdAt.toISOString(),
              note: set.note,
            }
          : null,
        previous: before
          ? { pages: before.pages, day: before.logDay ?? civilDay(before.readAt, timeZone) }
          : null,
        reading: reading
          ? {
              id: reading.id,
              pages: reading.pages,
              reset: reading.source === "reset",
              note: reading.note,
              readByName: reading.readByName,
              enteredAt: reading.createdAt.toISOString(),
              correctedByName: reading.correctedByName,
              correctedAt: reading.correctedAt?.toISOString() ?? null,
              source: reading.source as MeterSource,
              editable: may.open && may.mayChange(reading),
              editableUntil:
                may.open && !may.correct && may.mayChange(reading)
                  ? may.until(reading.createdAt).toISOString()
                  : null,
            }
          : null,
      };
    }),
  };
}

/**
 * Save a day's counters, all of them or none.
 *
 * Every refusal names its printer, so somebody who typed forty numbers is shown the
 * one that is wrong rather than told that something is.
 */
export async function saveSheet(
  ctx: AuthContext,
  companyId: string,
  day: string,
  entries: Required<SavePrintSheet["entries"][number]>[],
): Promise<PrintSheet> {
  const today = await todayFor(companyId);
  if (day > today) throw invalid("That day has not happened yet.");
  const may = await rights(ctx, companyId, day, today);
  assertDayOpen(may);

  const known = new Map((await repo.listPrinters(ctx, companyId)).map((p) => [p.deviceId, p]));
  const ids = entries.map((e) => e.deviceId);
  if (new Set(ids).size !== ids.length) throw invalid("A printer is in the list twice.");
  const existing = new Map((await repo.readingsOn(ids, day)).map((r) => [r.deviceId, r]));
  const at = await momentFor(companyId, day, today);
  const around = await repo.neighbours(ids, day, at);

  const mayReset = can(ctx, PERMISSIONS.DEVICE_METER_RESET);
  const problems: FieldErrors = {};
  for (const entry of entries) {
    const say = (message: string) => {
      problems[entry.deviceId] = message;
    };
    if (!known.has(entry.deviceId)) {
      say("This printer is not on the log.");
      continue;
    }
    const current = existing.get(entry.deviceId);
    if (current && !may.mayChange(current)) {
      say(COUNTER_LOCKED);
      continue;
    }
    if (entry.reset && current?.source !== "reset" && !mayReset) {
      say(MAY_NOT_RESET);
      continue;
    }
    const { before, after } = around.get(entry.deviceId) ?? {};
    if (before && entry.pages < before.pages && !entry.reset) {
      say(
        `Lower than the last reading of ${before.pages.toLocaleString("en-US")}. ` +
          (mayReset
            ? "If the printer was replaced or cleared, tick Counter reset."
            : "If the printer was replaced or cleared, ask a print log administrator to enter it."),
      );
    } else if (after && after.source !== "reset" && entry.pages > after.pages) {
      say(`Higher than the ${after.pages.toLocaleString("en-US")} it read afterwards.`);
    }
  }
  if (Object.keys(problems).length > 0) {
    throw invalid("Nothing was saved. Some counters need another look.", problems);
  }

  await repo.saveReadings(
    companyId,
    ctx.userId,
    day,
    at,
    entries.map((e) => ({
      deviceId: e.deviceId,
      pages: e.pages,
      source: e.reset ? "reset" : "daily",
      setFrom: e.reset ? (around.get(e.deviceId)?.before?.pages ?? null) : null,
      note: e.note || null,
    })),
  );
  return sheet(ctx, companyId, day);
}

/**
 * Make a printer's counter say what its display says now.
 *
 * Never refused for being lower or higher, unlike a reading: this is how a counter that
 * is wrong here is put right. Pages are counted from the new number.
 */
export async function setCounter(
  ctx: AuthContext,
  companyId: string,
  deviceId: string,
  input: { pages: number; note: string | null },
): Promise<{ printer: string; from: number | null; to: number }> {
  const printer = (await repo.listPrinters(ctx, companyId)).find((p) => p.deviceId === deviceId);
  if (!printer) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "That printer is not being logged");
  }
  const day = await todayFor(companyId);
  const from = await repo.setCounter(
    companyId,
    ctx.userId,
    deviceId,
    day,
    input.pages,
    input.note || null,
  );
  return { printer: printer.name, from, to: input.pages };
}

/** Take a day's reading away. Returns what it was, for the audit log. */
export async function removeReading(ctx: AuthContext, companyId: string, id: string) {
  const reading = await repo.getReading(id, companyId);
  const mine = await repo.listPrinters(ctx, companyId);
  if (!reading || !mine.some((p) => p.deviceId === reading.deviceId)) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Reading not found");
  }
  if (await repo.restsOnReading(id)) {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      "A cartridge's page count uses this counter, so it cannot be removed. Correct the number instead.",
    );
  }
  await repo.deleteReading(id);
  return { deviceId: reading.deviceId, day: reading.logDay, pages: reading.pages };
}

export interface PrinterPrints extends repo.PrinterRow {
  days: (DayPrints & { note: string | null; readByName: string | null })[];
}

/** Each printer's daily readings in a span, with the pages behind each one. */
export async function prints(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.SeriesFilter = {},
): Promise<PrinterPrints[]> {
  const series = await repo.seriesBetween(ctx, companyId, from, to, filter);
  return series.map(({ points, ...printer }) => {
    const daily = points.filter((p) => p.logDay !== null);
    return {
      ...printer,
      days: printsByDay(points)
        .map((d, i) => ({ ...d, note: daily[i]!.note, readByName: daily[i]!.readByName }))
        .filter((d) => d.day >= from && d.day <= to),
    };
  });
}

export interface MissedDay extends repo.PrinterRow {
  day: string;
}

/** Days a printer was expected to be read and was not. Today is not over, so never counts. */
export async function missed(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.SeriesFilter = {},
  read?: PrinterPrints[],
): Promise<MissedDay[]> {
  const { days } = await getDailyLogSettings(companyId, "print");
  const yesterday = addDays(await todayFor(companyId), -1);
  const until = to < yesterday ? to : yesterday;
  const done = new Map(
    (read ?? (await prints(ctx, companyId, from, to, filter))).map((p) => [
      p.deviceId,
      new Set(p.days.map((d) => d.day)),
    ]),
  );
  const within = (ids: string[] | undefined, id: string | null) =>
    !ids || ids.length === 0 || (id !== null && ids.includes(id));
  return (await repo.listPrinters(ctx, companyId))
    .filter(
      (p) =>
        within(filter.locationId, p.locationId) &&
        within(filter.departmentId, p.departmentId) &&
        within(filter.deviceId, p.deviceId),
    )
    .flatMap(({ since, ...printer }) =>
      expectedDays(since > from ? since : from, until, days)
        .filter((day) => !done.get(printer.deviceId)?.has(day))
        .map((day) => ({ ...printer, day })),
    );
}

const pagesOf = (rows: PrinterPrints[]) =>
  rows.reduce((sum, p) => sum + p.days.reduce((s, d) => s + (d.pages ?? 0), 0), 0);

/** Add up pages under a name, biggest first. */
function totals(rows: PrinterPrints[], nameOf: (row: PrinterPrints) => string) {
  const byName = new Map<string, number>();
  for (const row of rows) {
    const name = nameOf(row);
    byName.set(name, (byName.get(name) ?? 0) + pagesOf([row]));
  }
  return [...byName]
    .map(([label, value]) => ({ label, value }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
}

/** Add up pages by something about the day, in date order. */
export function byPeriod(rows: PrinterPrints[], keyOf: (day: string) => string) {
  const sums = new Map<string, number>();
  for (const { days } of rows) {
    for (const d of days) {
      if (d.pages !== null) sums.set(keyOf(d.day), (sums.get(keyOf(d.day)) ?? 0) + d.pages);
    }
  }
  return [...sums]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function summary(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.SeriesFilter,
): Promise<PrintSummary> {
  if (from > to) throw invalid("The first day is after the last.");
  if (daysApart(from, to) > 366) throw invalid("Choose a year or less.");
  const length = daysApart(from, to) + 1;
  // Twelve whole months ending with the one shown, whatever window was chosen.
  const [year, month] = to.split("-").map(Number) as [number, number];
  const yearBack = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);
  const [rows, before, months] = await Promise.all([
    prints(ctx, companyId, from, to, filter),
    prints(ctx, companyId, addDays(from, -length), addDays(from, -1), filter),
    prints(ctx, companyId, yearBack, to, filter),
  ]);
  return {
    pages: pagesOf(rows),
    previousPages: pagesOf(before),
    readings: rows.reduce((sum, p) => sum + p.days.length, 0),
    missed: (await missed(ctx, companyId, from, to, filter, rows)).length,
    printers: rows.filter((p) => p.days.length > 0).length,
    daily: byPeriod(rows, (day) => day),
    byPrinter: totals(rows, (p) => p.name).slice(0, 15),
    bySite: totals(rows, (p) => p.locationName ?? "No site"),
    byDepartment: totals(rows, (p) => p.departmentName ?? "No department"),
    monthly: byPeriod(months, (day) => day.slice(0, 7)),
  };
}

/* ---------------------------------- entries --------------------------------- */

export interface Entry extends repo.EntryRow {
  /** Since the entry before it. Null for the first, and where the counter started again. */
  printed: number | null;
  /** Typed after the day it stands for. */
  late: boolean;
  /** The day it stands for. */
  day: string;
}

/** Every counter typed in a span: the daily sheet, cartridge changes and device pages. */
export async function entries(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.SeriesFilter = {},
): Promise<Entry[]> {
  const timeZone = await timezoneFor(companyId);
  const rows = await repo.entriesBetween(
    ctx,
    companyId,
    startOfDayIn(from, timeZone),
    startOfDayIn(addDays(to, 1), timeZone),
    filter,
  );
  return rows.map((row) => {
    const day = row.logDay ?? civilDay(row.readAt, timeZone);
    return {
      ...row,
      day,
      late: civilDay(row.createdAt, timeZone) > day,
      printed:
        row.before === null || row.source === "reset" || row.pages < row.before
          ? null
          : row.pages - row.before,
    };
  });
}

/* --------------------------------- reminders -------------------------------- */

type Unread = Awaited<ReturnType<typeof repo.listPrinters>>[number];

async function unread(ctx: AuthContext, companyId: string, day: string): Promise<Unread[]> {
  const list = await repo.listPrinters(ctx, companyId);
  const read = new Set(
    (
      await repo.readingsOn(
        list.map((p) => p.deviceId),
        day,
      )
    ).map((r) => r.deviceId),
  );
  return list.filter((p) => !read.has(p.deviceId));
}

function tell(
  type: string,
  companyId: string,
  userIds: string[],
  left: Unread[],
  still = "",
): Promise<void> {
  const named = left
    .slice(0, 5)
    .map((p) => (p.locationName ? `${p.name} (${p.locationName})` : p.name));
  return notify({
    type,
    companyId,
    actorUserId: null,
    userIds,
    title:
      left.length === 1
        ? `${left[0]!.name} ${still}has no counter for today`
        : `${left.length} printers ${still}have no counter for today`,
    body: left.length > 5 ? `${named.join(", ")} and ${left.length - 5} more.` : named.join(", "),
    link: "/print-log",
  });
}

/** People holding a permission here, each with the unread printers they can see. */
async function tellHolders(
  type: string,
  permission: Permission,
  companyId: string,
  day: string,
  only: (printer: Unread) => boolean = () => true,
  still = "",
): Promise<void> {
  const groups = new Map<string, { userIds: string[]; left: Unread[] }>();
  for (const userId of await holdersOfPermissionAnywhere(permission)) {
    const ctx = await buildAuthContext(userId, companyId);
    if (!can(ctx, permission)) continue;
    const left = (await unread(ctx, companyId, day)).filter(only);
    if (left.length === 0) continue;
    // One message for everybody who would be sent the same one.
    const key = left.map((p) => p.deviceId).join();
    const group = groups.get(key) ?? { userIds: [], left };
    group.userIds.push(userId);
    groups.set(key, group);
  }
  for (const { userIds, left } of groups.values())
    await tell(type, companyId, userIds, left, still);
}

const remind = (companyId: string, day: string) =>
  tellHolders("print-log.missing", PERMISSIONS.PRINT_LOG_LOG, companyId, day);

/** Tell each site's managers about their sites, and the administrators about the rest. */
async function tellManagers(companyId: string, day: string): Promise<void> {
  const left = await unread(systemContext(companyId), companyId, day);
  if (left.length === 0) return;
  const sites = new Map<string, Set<string>>();
  const managed = new Set<string>();
  for (const { locationId, userId } of await repo.siteManagers(companyId)) {
    sites.set(userId, (sites.get(userId) ?? new Set()).add(locationId));
    managed.add(locationId);
  }
  for (const [userId, mine] of sites) {
    const theirs = left.filter((p) => p.locationId !== null && mine.has(p.locationId));
    if (theirs.length > 0) {
      await tell("print-log.overdue", companyId, [userId], theirs, "still ");
    }
  }
  const nobodys = (p: Unread) => p.locationId === null || !managed.has(p.locationId);
  if (left.some(nobodys)) {
    const admins = PERMISSIONS.PRINT_LOG_MANAGE;
    await tellHolders("print-log.overdue", admins, companyId, day, nobodys, "still ");
  }
}

/** Tell the head of the chosen department, or the administrators where it has none. */
async function tellHead(companyId: string, day: string): Promise<void> {
  const left = await unread(systemContext(companyId), companyId, day);
  if (left.length === 0) return;
  const { headDepartmentId } = await getPrintLogSettings(companyId);
  const heads = headDepartmentId ? await repo.headsOf(companyId, headDepartmentId) : [];
  if (heads.length > 0) {
    await tell("print-log.escalated", companyId, heads, left, "still ");
    return;
  }
  const admins = PERMISSIONS.PRINT_LOG_MANAGE;
  await tellHolders("print-log.escalated", admins, companyId, day, undefined, "still ");
}

export const runPrintLogReminders = (now?: Date) =>
  runDailyLogReminders("print", "printLog", remind, now, {
    manager: tellManagers,
    head: tellHead,
  });

export async function saveSettings(
  companyId: string,
  input: PrintLogSettings,
): Promise<PrintLogSettings> {
  const { headDepartmentId } = input;
  if (headDepartmentId && !(await repo.isDepartmentOf(companyId, headDepartmentId))) {
    const message = "Choose a department of this company.";
    throw invalid(message, { headDepartmentId: message });
  }
  await saveDailyLogSettings(companyId, "print", input);
  return input;
}
