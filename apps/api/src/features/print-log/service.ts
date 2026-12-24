// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily printer log: the sheet, what may be written on it, and its figures.
import {
  type AuthContext,
  type DayPrints,
  ERROR_CODES,
  type FieldErrors,
  LOG_BACKFILL_DAYS,
  type LoggedPrinter,
  PERMISSIONS,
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

import { getDailyLogSettings, runDailyLogReminders } from "@/core/daily-log.js";
import { AppError } from "@/core/errors.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { endOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import { notify } from "@/core/queue/notifications.js";
import * as repo from "@/features/print-log/repo.js";

const invalid = (message: string, fields?: FieldErrors) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, undefined, fields);
const forbidden = (message: string) => new AppError(403, ERROR_CODES.FORBIDDEN, message);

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

/** Whether this person may enter readings for a day, and change one already there. */
function rights(ctx: AuthContext, day: string, today: string) {
  const correct = can(ctx, PERMISSIONS.PRINT_LOG_CORRECT);
  const log = can(ctx, PERMISSIONS.PRINT_LOG_LOG);
  return {
    open: day <= today && (correct || (log && daysApart(day, today) <= LOG_BACKFILL_DAYS)),
    // Your own slip, the day you made it. After that it has been read by others.
    editable: (readBy: string | null) => correct || (log && day === today && readBy === ctx.userId),
  };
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
  const may = rights(ctx, day, today);
  return {
    day,
    today,
    open: may.open,
    rows: list.map((printer) => {
      const reading = readings.get(printer.deviceId);
      const before = around.get(printer.deviceId)?.before;
      return {
        ...printer,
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
              editable: may.open && may.editable(reading.readBy),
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
  const may = rights(ctx, day, today);
  if (!may.open) {
    throw forbidden(
      `Only somebody who may correct readings can fill in a day more than ${LOG_BACKFILL_DAYS} days ago`,
    );
  }

  const known = new Map((await repo.listPrinters(ctx, companyId)).map((p) => [p.deviceId, p]));
  const ids = entries.map((e) => e.deviceId);
  if (new Set(ids).size !== ids.length) throw invalid("A printer is in the list twice.");
  const existing = new Map((await repo.readingsOn(ids, day)).map((r) => [r.deviceId, r]));
  const at = await momentFor(companyId, day, today);
  const around = await repo.neighbours(ids, day, at);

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
    if (current && !may.editable(current.readBy)) {
      say("Already recorded. Only somebody who may correct readings can change it.");
      continue;
    }
    const { before, after } = around.get(entry.deviceId) ?? {};
    if (before && entry.pages < before.pages && !entry.reset) {
      say(
        `Lower than the last reading of ${before.pages.toLocaleString("en-US")}. ` +
          "If the printer was replaced or cleared, tick Counter reset.",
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
      note: e.note || null,
    })),
  );
  return sheet(ctx, companyId, day);
}

/** Take a day's reading away. Returns what it was, for the audit log. */
export async function removeReading(ctx: AuthContext, companyId: string, id: string) {
  const reading = await repo.getReading(id, companyId);
  const mine = await repo.listPrinters(ctx, companyId);
  if (!reading || !mine.some((p) => p.deviceId === reading.deviceId)) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "Reading not found");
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

/** Everybody's view, for work no person asked for. */
const systemContext = (companyId: string): AuthContext =>
  ({ companyId, isSuperadmin: true, locationIds: "all" }) as unknown as AuthContext;

/** Tell the people who read printers which are still to do today. */
async function remind(companyId: string, day: string): Promise<void> {
  const list = await repo.listPrinters(systemContext(companyId), companyId);
  const read = await repo.readingsOn(
    list.map((p) => p.deviceId),
    day,
  );
  const left = list.filter((p) => !read.some((r) => r.deviceId === p.deviceId));
  if (left.length === 0) return;
  const named = left.slice(0, 5).map((p) => p.name);
  await notify({
    type: "print-log.missing",
    companyId,
    actorUserId: null,
    title:
      left.length === 1
        ? `${named[0]} has no counter for today`
        : `${left.length} printers have no counter for today`,
    body: left.length > 5 ? `${named.join(", ")} and ${left.length - 5} more.` : named.join(", "),
    link: "/print-log",
  });
}

export const runPrintLogReminders = (now?: Date) =>
  runDailyLogReminders("print", "printLog", remind, now);
