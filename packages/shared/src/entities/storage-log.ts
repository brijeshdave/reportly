// Author: Brijesh Dave <https://github.com/brijeshdave>
// The daily storage log: the volumes on a NAS or a server, how full each was on a day,
// and the arithmetic that says when one runs out.
//
// Every size here is in GB. The unit on a volume is only how people read and type it.
import { z } from "zod";

import { daysApart, logDaySchema } from "@/entities/print-log.js";

export const STORAGE_UNITS = ["GB", "TB"] as const;
export type StorageUnit = (typeof STORAGE_UNITS)[number];

/** What a NAS or Windows calls a TB is 1,024 GB. */
export const GB_PER_UNIT: Record<StorageUnit, number> = { GB: 1, TB: 1024 };

const MOST_GB = 1024 * 1024 * 100;

export const STORAGE_LEVELS = ["ok", "warning", "critical"] as const;
export type StorageLevel = (typeof STORAGE_LEVELS)[number];

const percentSchema = z.number().int("Whole numbers only.").min(1).max(100);
const volumeFields = {
  name: z.string().trim().min(1, "Name the volume.").max(120),
  capacityGb: z
    .number({ message: "Type the size." })
    .positive("The size must be more than zero.")
    .max(MOST_GB, "That is more than any volume holds."),
  unit: z.enum(STORAGE_UNITS),
  warnPercent: percentSchema,
  criticalPercent: percentSchema,
};
const inOrder = (v: { warnPercent: number; criticalPercent: number }) =>
  v.warnPercent < v.criticalPercent;
const orderMessage = {
  message: "Critical must be higher than warning.",
  path: ["criticalPercent"],
};

export const createVolumeSchema = z
  .object({ deviceId: z.guid("Choose a device."), ...volumeFields })
  .refine(inOrder, orderMessage);
export type CreateVolume = z.infer<typeof createVolumeSchema>;
export const updateVolumeSchema = z.object(volumeFields).refine(inOrder, orderMessage);
export type UpdateVolume = z.infer<typeof updateVolumeSchema>;

export const storageVolumeSchema = z.object({
  id: z.string(),
  ...volumeFields,
  deviceId: z.string(),
  deviceName: z.string(),
  assetTag: z.string().nullable(),
  locationName: z.string().nullable(),
  departmentName: z.string().nullable(),
  /** The first day it is expected to be read. */
  since: logDaySchema,
});
export type StorageVolume = z.infer<typeof storageVolumeSchema>;

export const storageSheetRowSchema = storageVolumeSchema.extend({
  previous: z.object({ usedGb: z.number(), day: logDaySchema }).nullable(),
  reading: z
    .object({
      id: z.string(),
      usedGb: z.number(),
      /** The volume's size when it was read, which may not be its size now. */
      capacityGb: z.number(),
      note: z.string().nullable(),
      readByName: z.string().nullable(),
      editable: z.boolean(),
    })
    .nullable(),
});
export type StorageSheetRow = z.infer<typeof storageSheetRowSchema>;

export const storageSheetSchema = z.object({
  day: logDaySchema,
  today: logDaySchema,
  open: z.boolean(),
  rows: z.array(storageSheetRowSchema),
});
export type StorageSheet = z.infer<typeof storageSheetSchema>;

export const saveStorageSheetSchema = z.object({
  entries: z
    .array(
      z.object({
        volumeId: z.guid(),
        usedGb: z
          .number({ message: "Type how much is used." })
          .min(0, "Zero or more.")
          .max(MOST_GB),
        note: z.string().trim().max(500).nullable().default(null),
      }),
    )
    .min(1, "Type at least one figure.")
    .max(1000),
});
export type SaveStorageSheet = z.input<typeof saveStorageSheetSchema>;

const storageUsageSchema = z.object({
  id: z.string(),
  name: z.string(),
  deviceName: z.string(),
  locationName: z.string().nullable(),
  /** The day of the latest reading in the span, and what it said. */
  day: logDaySchema,
  usedGb: z.number(),
  capacityGb: z.number(),
  percent: z.number(),
  level: z.enum(STORAGE_LEVELS),
  /** Null until there is a week of readings to go on. */
  perDayGb: z.number().nullable(),
  /** Null where it is not filling up, or not enough is known. */
  daysLeft: z.number().int().nullable(),
  points: z.array(z.object({ day: logDaySchema, usedGb: z.number(), percent: z.number() })),
});
export type StorageUsage = z.infer<typeof storageUsageSchema>;

export const storageSummarySchema = z.object({
  /** Fullest first. A volume with no reading in the span is left out. */
  volumes: z.array(storageUsageSchema),
  usedGb: z.number(),
  capacityGb: z.number(),
  readings: z.number().int(),
  missed: z.number().int(),
});
export type StorageSummary = z.infer<typeof storageSummarySchema>;

export const percentUsed = (usedGb: number, capacityGb: number): number =>
  capacityGb > 0 ? (usedGb / capacityGb) * 100 : 0;

export function storageLevel(
  percent: number,
  limits: { warnPercent: number; criticalPercent: number },
): StorageLevel {
  if (percent >= limits.criticalPercent) return "critical";
  return percent >= limits.warnPercent ? "warning" : "ok";
}

/** A size for reading: TB from 1 TB up, GB below. */
export function formatStorage(gb: number): string {
  const [value, unit, places] = Math.abs(gb) >= 1024 ? [gb / 1024, "TB", 2] : [gb, "GB", 1];
  return `${value.toLocaleString("en-US", { maximumFractionDigits: places })} ${unit}`;
}

/** A forecast from less than this would be one busy afternoon drawn out for a year. */
export const TREND_MIN_DAYS = 7;
export const TREND_MIN_READINGS = 3;
/** How far back growth is measured, so last year's pace does not decide this month's. */
export const TREND_WINDOW_DAYS = 30;

/**
 * GB a day, from a straight line through the readings.
 *
 * Not last minus first: one clean-up on either end would then be the whole answer.
 */
export function storageGrowth(points: readonly { day: string; usedGb: number }[]): number | null {
  const last = points.at(-1);
  if (!last) return null;
  const recent = points.filter((p) => daysApart(p.day, last.day) <= TREND_WINDOW_DAYS);
  if (recent.length < TREND_MIN_READINGS || daysApart(recent[0]!.day, last.day) < TREND_MIN_DAYS) {
    return null;
  }
  const xs = recent.map((p) => daysApart(recent[0]!.day, p.day));
  const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
  const meanY = recent.reduce((sum, p) => sum + p.usedGb, 0) / recent.length;
  const across = recent.reduce((sum, p, i) => sum + (xs[i]! - meanX) * (p.usedGb - meanY), 0);
  const along = xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
  return across / along;
}

/** Whole days until it is full at this pace. Null if it is not filling up. */
export function daysToFull(
  usedGb: number,
  capacityGb: number,
  perDayGb: number | null,
): number | null {
  if (usedGb >= capacityGb) return 0;
  // Under 1 MB a day is a line that is flat but for rounding.
  if (perDayGb === null || perDayGb < 0.001) return null;
  return Math.floor((capacityGb - usedGb) / perDayGb);
}
