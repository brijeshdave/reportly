// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily printer counter log: which printers are read, what each said on a day,
// and the one piece of arithmetic that turns counters into pages.
import { z } from "zod";

import { METER_SOURCES } from "@/entities/part.js";

export const logDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a day.");

/** How far back somebody may fill in a day they missed without the correct permission. */
export const LOG_BACKFILL_DAYS = 7;

/** When a daily log is expected, and when to chase it. */
export const dailyLogSettingsSchema = z.object({
  /** ISO weekdays, 1 for Monday. A day that is not here is never counted as missed. */
  days: z
    .array(z.number().int().min(1).max(7))
    .min(1, "Choose at least one day.")
    .refine((days) => new Set(days).size === days.length, "A day is in the list twice."),
  /** The hour, in the company's time zone, to remind people. Null never reminds. */
  remindAt: z.number().int().min(0).max(23).nullable(),
});
export type DailyLogSettings = z.infer<typeof dailyLogSettingsSchema>;
export const DEFAULT_DAILY_LOG: DailyLogSettings = { days: [1, 2, 3, 4, 5, 6], remindAt: null };

/** How long somebody may change a counter they typed. Null is until that day ends. */
export const DEFAULT_COUNTER_EDIT_MINUTES = 60;

const graceSchema = z.number().int().min(1).max(12).nullable().default(null);

/**
 * The print log also says who hears next while a printer is still unread that day: its
 * site's managers after one grace period, then the head of a chosen department.
 */
export const printLogSettingsSchema = dailyLogSettingsSchema
  .extend({
    /** Hours after the reminder. Null never tells them. */
    managerAfter: graceSchema,
    /** Hours after the site managers. */
    headAfter: graceSchema,
    headDepartmentId: z.guid().nullable().default(null),
    /** Nought locks a counter as it is saved. */
    editMinutes: z.number().int().min(0).max(1440).nullable().default(DEFAULT_COUNTER_EDIT_MINUTES),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (v.managerAfter !== null && v.remindAt === null) {
      issue("managerAfter", "Choose when to remind people first.");
    }
    if (v.headAfter !== null && v.managerAfter === null) {
      issue("headAfter", "Choose when to tell the site manager first.");
    }
    if (v.headAfter !== null && v.headDepartmentId === null) {
      issue("headDepartmentId", "Whose head should be told?");
    }
    if ((v.remindAt ?? 0) + (v.managerAfter ?? 0) + (v.headAfter ?? 0) > 23) {
      issue(v.headAfter === null ? "managerAfter" : "headAfter", "That runs past midnight.");
    }
  });
export type PrintLogSettings = z.output<typeof printLogSettingsSchema>;
export type SavePrintLogSettings = z.input<typeof printLogSettingsSchema>;

const placeSchema = {
  deviceId: z.string(),
  name: z.string(),
  assetTag: z.string().nullable(),
  identifier: z.string().nullable(),
  model: z.string().nullable(),
  typeName: z.string().nullable(),
  locationName: z.string().nullable(),
  departmentName: z.string().nullable(),
};

export const loggedPrinterSchema = z.object({
  ...placeSchema,
  /** The first day it is expected to be read. */
  since: logDaySchema,
});
export type LoggedPrinter = z.infer<typeof loggedPrinterSchema>;

export const addPrintersSchema = z
  .object({
    deviceIds: z.array(z.guid()).max(500).default([]),
    /** Every active device of this type, for adding a whole fleet at once. */
    typeId: z.guid().optional(),
  })
  .refine((v) => v.deviceIds.length > 0 || v.typeId, { message: "Choose a printer." });

export const printSheetRowSchema = z.object({
  ...placeSchema,
  /** The last time the counter was set by hand on this day, rather than read. */
  counterSet: z
    .object({
      from: z.number().int().nullable(),
      to: z.number().int(),
      byName: z.string().nullable(),
      at: z.string(),
      note: z.string().nullable(),
    })
    .nullable(),
  /** The counter before this day, from whatever last read it. */
  previous: z.object({ pages: z.number().int(), day: logDaySchema }).nullable(),
  reading: z
    .object({
      id: z.string(),
      pages: z.number().int(),
      reset: z.boolean(),
      note: z.string().nullable(),
      readByName: z.string().nullable(),
      /** When it was typed, which for a day filled in later is not the day itself. */
      enteredAt: z.string(),
      correctedByName: z.string().nullable(),
      correctedAt: z.string().nullable(),
      /** Where it was typed: this sheet, a cartridge change or the device's page. */
      source: z.enum(METER_SOURCES),
      /** Whether the caller may change it. */
      editable: z.boolean(),
      /** When that ends, for somebody who may only change their own. */
      editableUntil: z.string().nullable(),
    })
    .nullable(),
});
export type PrintSheetRow = z.infer<typeof printSheetRowSchema>;

export const printSheetSchema = z.object({
  day: logDaySchema,
  today: logDaySchema,
  /** Whether the caller may enter readings for this day at all. */
  open: z.boolean(),
  rows: z.array(printSheetRowSchema),
});
export type PrintSheet = z.infer<typeof printSheetSchema>;

/** Make a printer's counter say what its display says, higher or lower than before. */
export const setCounterSchema = z.object({
  pages: z
    .number({ message: "Type the counter." })
    .int("Whole pages only.")
    .min(0, "Zero or more.")
    .max(100_000_000, "That is more than any counter holds."),
  note: z.string().trim().max(500).nullable().default(null),
});
export type SetCounter = z.input<typeof setCounterSchema>;

export const savePrintSheetSchema = z.object({
  entries: z
    .array(
      z.object({
        deviceId: z.guid(),
        pages: z
          .number({ message: "Type the counter." })
          .int("Whole pages only.")
          .min(0, "Zero or more.")
          .max(100_000_000, "That is more than any counter holds."),
        /** The counter started again: a replaced printer or a cleared total. */
        reset: z.boolean().default(false),
        note: z.string().trim().max(500).nullable().default(null),
      }),
    )
    .min(1, "Type at least one counter.")
    .max(1000),
});
export type SavePrintSheet = z.input<typeof savePrintSheetSchema>;

const figureSchema = z.object({ label: z.string(), value: z.number() });
export const printSummarySchema = z.object({
  pages: z.number(),
  previousPages: z.number(),
  readings: z.number().int(),
  missed: z.number().int(),
  printers: z.number().int(),
  /** One point per day with a reading. A day nobody read is absent, not nought. */
  daily: z.array(figureSchema),
  byPrinter: z.array(figureSchema),
  bySite: z.array(figureSchema),
  byDepartment: z.array(figureSchema),
  monthly: z.array(figureSchema),
});
export type PrintSummary = z.infer<typeof printSummarySchema>;

/** Whole days from one `YYYY-MM-DD` to another. */
export function daysApart(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
}

/** 1 for Monday to 7 for Sunday. */
export function isoWeekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
}

/** The days in a span a log was expected on, both ends included. */
export function expectedDays(from: string, to: string, weekdays: readonly number[]): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (weekdays.includes(isoWeekday(day))) days.push(day);
  }
  return days;
}

export interface CounterPoint {
  pages: number;
  source: string;
  /** Set only on a daily reading: the day it stands for. */
  logDay: string | null;
}

export interface DayPrints {
  day: string;
  counter: number;
  /** Null for the first reading, and where a reset left nothing to compare. */
  pages: number | null;
  /** How many days those pages were printed over. More than one means days were missed. */
  days: number | null;
}

/**
 * Pages per daily reading, from one printer's whole series, oldest first.
 *
 * Readings taken between two daily ones, at a cartridge swap say, are stepped through
 * rather than ignored: a reset between them would otherwise hide in the difference.
 * The step onto a reset is not pages anybody printed, so it counts for nothing.
 */
export function printsByDay(series: readonly CounterPoint[]): DayPrints[] {
  const result: DayPrints[] = [];
  let last: number | null = null;
  let lastDay: string | null = null;
  let sum = 0;
  let measured = false;
  for (const point of series) {
    if (last !== null && point.source !== "reset" && point.pages >= last) {
      sum += point.pages - last;
      measured = true;
    }
    last = point.pages;
    if (point.logDay === null) continue;
    result.push({
      day: point.logDay,
      counter: point.pages,
      pages: lastDay !== null && measured ? sum : null,
      days: lastDay === null ? null : daysApart(lastDay, point.logDay),
    });
    lastDay = point.logDay;
    sum = 0;
    measured = false;
  }
  return result;
}
