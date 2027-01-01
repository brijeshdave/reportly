// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync: filling the device register from Snipe-IT, one way.
//
// Nothing here ever describes a write to Snipe-IT. The register follows it; it does
// not follow the register.
import { z } from "zod";

/** What a sync may set on a device, in the order the mapping screen lists them. */
export const SYNC_TARGETS = [
  "name",
  "assetTag",
  "identifier",
  "model",
  "typeId",
  "locationId",
  "departmentId",
  "status",
] as const;
export type SyncTarget = (typeof SYNC_TARGETS)[number];

export const SYNC_TARGET_LABELS: Record<SyncTarget, string> = {
  name: "Name",
  assetTag: "Asset ID",
  identifier: "Serial",
  model: "Model",
  typeId: "Type",
  locationId: "Site",
  departmentId: "Department",
  status: "Status",
};

/** The three that point at another record here, and so can fail to match one. */
export const SYNC_LOOKUPS = ["typeId", "locationId", "departmentId"] as const;
export type SyncLookup = (typeof SYNC_LOOKUPS)[number];

/** Snipe-IT's own fields. A custom one is `custom:` and its name there. */
export const SNIPE_FIELDS = [
  { key: "name", label: "Asset name" },
  { key: "asset_tag", label: "Asset tag" },
  { key: "serial", label: "Serial" },
  { key: "category", label: "Category" },
  { key: "model", label: "Model" },
  { key: "model_number", label: "Model number" },
  { key: "manufacturer", label: "Manufacturer" },
  { key: "location", label: "Location (where it is now)" },
  { key: "rtd_location", label: "Default location" },
  { key: "company", label: "Company" },
  { key: "status_label", label: "Status label" },
  { key: "status_type", label: "Status type" },
] as const;

export const syncRuleSchema = z.object({
  /** Null leaves the field to Reportly. */
  source: z.string().max(200).nullable(),
  /** `overwrite`: Snipe-IT wins. `fill`: only where Reportly has nothing. */
  mode: z.enum(["overwrite", "fill"]).default("overwrite"),
});
export type SyncRule = z.infer<typeof syncRuleSchema>;

export const syncFieldMapSchema = z.object({
  name: syncRuleSchema,
  assetTag: syncRuleSchema,
  identifier: syncRuleSchema,
  // Defaulted, so a setup saved before there was a model goes on working and fills it.
  model: syncRuleSchema.default({ source: "model", mode: "overwrite" }),
  typeId: syncRuleSchema,
  locationId: syncRuleSchema,
  departmentId: syncRuleSchema,
  status: syncRuleSchema,
});
export type SyncFieldMap = z.infer<typeof syncFieldMapSchema>;

export const DEFAULT_SYNC_MAP: SyncFieldMap = {
  name: { source: "name", mode: "overwrite" },
  assetTag: { source: "asset_tag", mode: "overwrite" },
  identifier: { source: "serial", mode: "overwrite" },
  model: { source: "model", mode: "overwrite" },
  typeId: { source: "category", mode: "overwrite" },
  locationId: { source: "location", mode: "overwrite" },
  departmentId: { source: "custom:Department (Asset)", mode: "overwrite" },
  status: { source: "status_type", mode: "overwrite" },
};

const nameList = z.array(z.string().trim().min(1).max(200)).max(200);

export const syncAliasSchema = z.object({
  target: z.enum(SYNC_LOOKUPS),
  /** What Snipe-IT calls it. */
  externalName: z.string().trim().min(1).max(200),
  /** The type, site or department here it means. */
  targetId: z.guid(),
});
export type SyncAlias = z.infer<typeof syncAliasSchema>;

/** How often a sync may run by itself, in hours. */
export const SYNC_INTERVALS = [1, 2, 4, 6, 12, 24] as const;

export const saveDeviceSyncSchema = z.object({
  baseUrl: z
    .url({ protocol: /^https?$/, message: "Type the full address, starting https://" })
    .max(500),
  /** Left out keeps the stored one. Never sent back by the API. */
  token: z.string().trim().min(1).max(5000).optional(),
  fieldMap: syncFieldMapSchema,
  /** Empty means every one of them. Names as Snipe-IT has them. */
  companies: nameList.default([]),
  categories: nameList.default([]),
  /**
   * Categories whose devices are only kept up to date: never added, removed, retired or
   * given another type. A device with cartridges or counters is always treated so.
   */
  updateOnly: nameList.default([]),
  /**
   * The department new device types are created in, for a category with no match.
   * Null creates none. Sites and departments are never created.
   */
  newTypesDepartmentId: z.guid().nullable().default(null),
  /** Add assets Reportly does not have yet, or only keep known ones up to date. */
  createNew: z.boolean().default(true),
  /** A device that has gone from Snipe-IT: say so, or retire it here as well. */
  missing: z.enum(["flag", "deactivate"]).default("flag"),
  /** Run once a day at this hour, in the company's time zone. Not with `everyHours`. */
  dailyHour: z.number().int().min(0).max(23).nullable().default(null),
  /** Run again this many hours after the last automatic run. Both null is by hand only. */
  everyHours: z.literal(SYNC_INTERVALS).nullable().default(null),
  aliases: z.array(syncAliasSchema).max(1000).default([]),
});
export type SaveDeviceSync = z.infer<typeof saveDeviceSyncSchema>;

export const deviceSyncConfigSchema = saveDeviceSyncSchema.omit({ token: true }).extend({
  baseUrl: z.string(),
  tokenSet: z.boolean(),
  /** A sync, preview or undo is going on, and another has to wait for it. */
  running: z.boolean(),
  /** Automatic runs wait for somebody to sync by hand, because one was undone. */
  paused: z.boolean(),
  /** When a sync last finished, whether or not it found anything to change. */
  lastCheckedAt: z.string().datetime().nullable(),
  /** When the next one by interval is due. Null for the other ways of running. */
  nextRunAt: z.string().datetime().nullable(),
  /** Why the last automatic run failed. Null once one has worked. */
  lastError: z.string().nullable(),
});
export type DeviceSyncConfig = z.infer<typeof deviceSyncConfigSchema>;

/** What the mapping screen offers, read from the live Snipe-IT. */
export const snipeOptionsSchema = z.object({
  customFields: z.array(z.string()),
  companies: z.array(z.string()),
  /** With how many assets each holds, where Snipe-IT says. */
  categories: z.array(z.object({ name: z.string(), assets: z.number().int().nullable() })),
});
export type SnipeOptions = z.infer<typeof snipeOptionsSchema>;

/** What a Snipe-IT name can be matched to here. */
export const syncTargetsSchema = z.object({
  typeId: z.array(z.object({ id: z.string(), name: z.string() })),
  locationId: z.array(z.object({ id: z.string(), name: z.string() })),
  departmentId: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type SyncTargets = z.infer<typeof syncTargetsSchema>;

/** A type that does not exist until the run is applied is planned as this and its name. */
export const NEW_TYPE_PREFIX = "new-type:";

/** One of Snipe-IT's names, and what the run took it to mean. */
export const syncNameSchema = z.object({
  target: z.enum(SYNC_LOOKUPS),
  name: z.string(),
  devices: z.number().int(),
  /** Null when nothing matched. `new-type:…` when it will be created. */
  matchId: z.string().nullable(),
});
export type SyncName = z.infer<typeof syncNameSchema>;

export const previewSyncSchema = z.object({
  /**
   * Also remove the devices here that Snipe-IT does not have, so the register ends up
   * as Snipe-IT's. One with history is kept and marked inactive instead.
   */
  removeOthers: z.boolean().default(false),
});

export const SYNC_ACTIONS = ["create", "update", "missing", "remove", "skip"] as const;
export type SyncAction = (typeof SYNC_ACTIONS)[number];

export const syncChangeSchema = z.object({
  target: z.enum(SYNC_TARGETS),
  /** Stored values: an id for a lookup. */
  before: z.string().nullable(),
  after: z.string().nullable(),
  /** The same two as somebody would read them. */
  beforeLabel: z.string().nullable(),
  afterLabel: z.string().nullable(),
});
export type SyncChange = z.infer<typeof syncChangeSchema>;

export const syncItemSchema = z.object({
  /** Snipe-IT's id. Null for a device that has gone from there. */
  externalId: z.number().int().nullable(),
  deviceId: z.string().nullable(),
  action: z.enum(SYNC_ACTIONS),
  label: z.string(),
  changes: z.array(syncChangeSchema),
  /** Names with nothing here to match, and why an item was skipped. */
  problems: z.array(z.string()),
  /** The names behind those problems that a person could match once. */
  unmatched: z.array(z.object({ target: z.enum(SYNC_LOOKUPS), name: z.string() })),
  /** True when this run is what paired the two, so restoring it can unpair them. */
  newlyMatched: z.boolean(),
  /** Kept up to date only: its type and status are not the sync's to change. */
  updateOnly: z.boolean().optional(),
  /** What a removed device had besides the mapped fields, so undoing brings it all back. */
  removed: z.object({ assetId: z.string().nullable(), createdAt: z.string() }).optional(),
  /** Set once applied: false means it was left alone, and `problems` says why. */
  applied: z.boolean().optional(),
});
export type SyncItem = z.infer<typeof syncItemSchema>;

export const syncCountsSchema = z.object({
  fetched: z.number().int(),
  create: z.number().int(),
  update: z.number().int(),
  unchanged: z.number().int(),
  missing: z.number().int(),
  skip: z.number().int(),
  /** Absent on runs made before removing was possible. */
  remove: z.number().int().default(0),
  updateOnly: z.number().int().default(0),
  unmatched: z.number().int(),
});
export type SyncCounts = z.infer<typeof syncCountsSchema>;

export const SYNC_RUN_STATUSES = ["preview", "applied", "restored", "failed"] as const;

export const syncRunSummarySchema = z.object({
  id: z.guid(),
  status: z.enum(SYNC_RUN_STATUSES),
  trigger: z.enum(["manual", "schedule"]),
  startedByName: z.string().nullable(),
  counts: syncCountsSchema,
  error: z.string().nullable(),
  createdAt: z.string().datetime(),
  appliedAt: z.string().datetime().nullable(),
});
export type SyncRunSummary = z.infer<typeof syncRunSummarySchema>;

export const syncRunSchema = syncRunSummarySchema.extend({
  items: z.array(syncItemSchema),
  names: z.array(syncNameSchema),
});
export type SyncRun = z.infer<typeof syncRunSchema>;
