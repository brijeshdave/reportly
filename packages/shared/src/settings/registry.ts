// Author: Brijesh Dave <https://github.com/brijeshdave>
// The settings registry: every configurable setting is declared here once, with
// its Zod schema, scope rules, and (implicitly) its defaults. API validates writes
// against these; web renders forms from them. Every field carries a default, so
// `schema.parse({})` yields the setting's default value.
import { z } from "zod";

import { packExportChoiceSchema } from "@/entities/analytics.js";
import { ispAlertsSchema } from "@/entities/isp.js";
import { memoSettingsSchema } from "@/entities/memo.js";
import {
  ALL_NOTIFICATION_TYPES,
  notificationLaneOverridesSchema,
  notificationMatrixSchema,
} from "@/entities/notification.js";
import { shiftColorSchema } from "@/entities/shift.js";
import {
  DEFAULT_PAGE_SIZE,
  filterSchema,
  pageSizeSchema,
  sortDirSchema,
} from "@/http/pagination.js";

export const SETTING_SCOPES = ["system", "company", "user"] as const;
export type SettingScope = (typeof SETTING_SCOPES)[number];

export interface SettingDef<S extends z.ZodTypeAny = z.ZodTypeAny> {
  namespace: string;
  key: string;
  schema: S;
  /** May an individual user override the value? */
  userOverridable: boolean;
  /**
   * May a company override it?
   *
   * Off by default, and deliberately: most settings here describe the
   * installation — where mail goes, how long a session lasts, what a password
   * must contain — and letting one tenant answer those differently is either
   * meaningless or a security hole. Opt a setting in only when each company
   * genuinely should decide it for itself.
   */
  companyOverridable?: boolean;
  description: string;
  /**
   * Suggested keys for a `record` field, by field name.
   *
   * Declared beside the schema rather than worked out by the form, because only
   * the setting knows what belongs in it — a record keyed by a plain string tells
   * the form nothing, and the form guessing would be a second source of truth.
   */
  keyOptions?: Record<string, readonly string[]>;
  /**
   * Where a string field's choices come from, when they are too many — or too
   * changeable — to write down here.
   *
   * `timezones` means the runtime's own database, read at render. Shipping six
   * hundred zone names in this package would put a list that ages with every
   * daylight-saving amendment inside a package that ships once.
   */
  optionSource?: Record<string, "timezones">;
}

// --- auth ---
export const passwordPolicySchema = z.object({
  minLength: z.number().int().min(8).max(128).default(12),
  requireUppercase: z.boolean().default(true),
  requireNumber: z.boolean().default(true),
  requireSymbol: z.boolean().default(false),
  /** 0 = passwords never expire. */
  expiryDays: z.number().int().min(0).default(0),
  /** How many previous passwords may not be reused. */
  reuseCount: z.number().int().min(0).default(3),
});

export const sessionSettingsSchema = z.object({
  expiresInSeconds: z
    .number()
    .int()
    .min(300)
    .default(60 * 60 * 24 * 7),
  updateAgeSeconds: z
    .number()
    .int()
    .min(0)
    .default(60 * 60 * 24),
});

export const authRateLimitSchema = z.object({
  signInMax: z.number().int().min(1).default(5),
  signInWindowSeconds: z.number().int().min(1).default(60),
});

export const inviteSettingsSchema = z.object({
  expiryHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(72),
});

// --- contact channels ---
/**
 * Where a channel's verification code is actually sent. Email needs nothing — the
 * app already has a mailer. The rest need a provider, and a channel with no
 * provider configured reports itself unavailable rather than pretending to send.
 *
 * Blank means "not configured". Secrets live in the settings store, as SSO client
 * secrets already do.
 */
export const channelProvidersSchema = z.object({
  /** Twilio (or an API-compatible gateway) carries SMS and WhatsApp. */
  twilioAccountSid: z.string().trim().default(""),
  twilioAuthToken: z.string().trim().default(""),
  /** Sender for plain SMS to the mobile, e.g. +15551234567. */
  twilioSmsFrom: z.string().trim().default(""),
  /** Sender for WhatsApp, e.g. whatsapp:+14155238886. */
  twilioWhatsappFrom: z.string().trim().default(""),
  /** Bot token from @BotFather. The user must have started a chat with the bot. */
  telegramBotToken: z.string().trim().default(""),
  /** Bot token from the Discord developer portal. */
  discordBotToken: z.string().trim().default(""),
});

export type ChannelProviders = z.infer<typeof channelProvidersSchema>;

export const channelVerificationSchema = z.object({
  codeLength: z.number().int().min(4).max(10).default(6),
  expiryMinutes: z.number().int().min(1).max(60).default(10),
  /** Wrong guesses allowed before the code is burned. */
  maxAttempts: z.number().int().min(1).max(10).default(5),
  /** How long before another code may be requested for the same channel. */
  resendCooldownSeconds: z
    .number()
    .int()
    .min(0)
    .max(60 * 10)
    .default(60),
});

export type ChannelVerificationSettings = z.infer<typeof channelVerificationSchema>;

// --- notifications ---
/**
 * The master switch per channel, and how long a read notification is kept.
 *
 * The four messaging channels default **off**. Their providers are unconfigured
 * on a fresh install, and a channel that is enabled without a provider does not
 * degrade — every send fails, in a worker, out of sight of whoever turned it on.
 * Off is the honest default; the admin screen says what each one still needs.
 *
 * `retentionDays` prunes *read* notifications only. An inbox that quietly deletes
 * what you have not read is worse than a long inbox.
 */
export const notificationDeliverySchema = z.object({
  inappEnabled: z.boolean().default(true),
  emailEnabled: z.boolean().default(true),
  mobileEnabled: z.boolean().default(false),
  whatsappEnabled: z.boolean().default(false),
  telegramEnabled: z.boolean().default(false),
  discordEnabled: z.boolean().default(false),
  /** 0 keeps read notifications for ever. */
  retentionDays: z
    .number()
    .int()
    .min(0)
    .max(365 * 5)
    .default(90),
  /**
   * How far up the reporting line an event about somebody's work travels.
   *
   * Reported from use: "as HOD I am being shown this type of applications from even
   * the team that is not in my direct reporting line." It was a constant of three,
   * with a comment admitting it was a judgement — so a filing at the bottom of a deep
   * organisation landed on a director, and there was no way to say otherwise.
   *
   * **One by default**: your own direct reports, and nobody else's. A head of
   * department who wants to see two or three levels down can say so; the reverse —
   * discovering you are being told about strangers and having no switch — is the
   * complaint this answers.
   */
  uplineDepth: z.number().int().min(1).max(6).default(1),
  /**
   * Whether an event may climb past the department it happened in.
   *
   * A person can hold more than one department membership, each with its own
   * `reports_to`. The walk followed every one of them, so a supervisor who sits in
   * two departments carried their team's notifications up **both** chains — and a
   * head of department was told about work by people they have never managed. On,
   * the walk stays inside the branch the subject's own membership belongs to.
   */
  uplineSameBranchOnly: z.boolean().default(true),
});

export type NotificationDeliverySettings = z.infer<typeof notificationDeliverySchema>;

// --- rotables ("Cartridges") ---
/**
 * The module switch and its one rule, decided per company.
 *
 * Off by default and deliberately: a company that does not refill anything should
 * never see the screens, and an upgrade must not hand every tenant a module they
 * did not ask for.
 *
 * `failureWindowDays` is how soon a part coming back faulty counts as the
 * service's fault. Inside it, the points for that service are reversed by a
 * compensating entry; outside it, the part simply wore out and nobody is docked.
 * Fourteen days is a judgement, which is exactly why it is a setting.
 */
export const partsModuleSchema = z.object({
  enabled: z.boolean().default(false),
  failureWindowDays: z
    .number({ message: "Type a number of days." })
    .int("Whole days only.")
    .min(0, "Zero or more — zero switches the reversal off.")
    .max(365, "A year is as far out as this can reach.")
    .default(14),
});

export type PartsModuleSettings = z.infer<typeof partsModuleSchema>;

/** A feature with nothing to configure beyond whether it is there. */
export const featureSwitchSchema = z.object({ enabled: z.boolean().default(false) });

// --- reports / appraisal ---
export const appraisalSettingsSchema = z.object({
  /**
   * How points decay up the reporting line. A report in a manager's downline
   * credits them `rollupFactor ^ depth × the report's points` (depth 1 = a direct
   * report). 0 turns roll-up off; 1 would give every manager the full amount.
   *
   * Changing this is forward-only: points are frozen into a ledger when a report is
   * appraised, so a new factor never rewrites reports already scored.
   */
  rollupFactor: z.number().min(0).max(1).default(0.25),
});

export type AppraisalSettings = z.infer<typeof appraisalSettingsSchema>;

export const reportEntrySettingsSchema = z.object({
  /**
   * The grace period for filing an entry, in days — how far back it may be dated. An
   * **issue** is judged by when it *occurred* (so a real issue reported a few days late
   * is fine, but an ancient one is refused); a **work log** by its report date, which is
   * when its points count. An entry past the grace is refused (a superadmin is exempt).
   * The default (3650) effectively disables the limit — lower it to enforce one.
   */
  graceDays: z.number().int().min(0).max(3650).default(3650),
  /**
   * Whether the grace period applies to superadmins too.
   *
   * Off by default, which is how the limit shipped: a superadmin is the person who
   * fixes a mess, and locking them out of correcting a date makes the mess
   * permanent. But on an installation where the superadmin is also somebody filing
   * their own work, "the rule applies to everyone but me" makes the rule impossible
   * to test and easy to believe broken — reported exactly that way. A switch, so
   * either reading is available and neither is assumed.
   */
  graceAppliesToSuperadmins: z.boolean().default(false),
  /**
   * Whether an issue must carry what was done about it before it can be submitted.
   *
   * Reported from use: "in journal entry usesr are skikking work done entry because
   * they have option for I already did the work. i need a setting that i can use to
   * disable this to make workdone mendatory."
   *
   * The editor offers "I already did the work" so a breakdown can be raised now and
   * written up later, which is the right default — an issue reported at the machine
   * beats a tidy one reported at a desk. But where the work is in fact always done
   * before anybody types, that option is just a way of skipping the record, so this
   * switch removes it: the section stays open and a submit without a summary is
   * refused. A **draft** is exempt, because a draft is for something unfinished.
   */
  requireWorkOnIssue: z.boolean().default(false),
  /* Narrower than it once was, and worth saying plainly: an issue can no longer be
     *resolved* without work either way — resolving refuses an empty work log, and asks
     for a root cause and preventive measures besides. What this switch governs is
     whether the work must be written down **at filing time**, which is the shortcut it
     was added to remove. */
});

export type ReportEntrySettings = z.infer<typeof reportEntrySettingsSchema>;

/**
 * How far ahead a task may be due, by priority.
 *
 * Asked for from use: "don't allow users to create tasks without due date and due
 * date should be within limit… for low priority to critical --> more days to less
 * days". A due date is now required outright rather than being a setting, because a
 * task nobody has to finish by a date is the thing being complained about; the part
 * worth configuring is how long each priority gets.
 *
 * Four flat fields rather than one nested object: the admin screen is generated from
 * this schema, and it draws a number box per field. The ceiling is counted in whole
 * days from today, so "urgent, 2" means today, tomorrow or the day after.
 */
export const taskDueSettingsSchema = z.object({
  lowDays: z.number().int().min(1).max(3650).default(30),
  normalDays: z.number().int().min(1).max(3650).default(14),
  highDays: z.number().int().min(1).max(3650).default(7),
  urgentDays: z.number().int().min(1).max(3650).default(2),
  /**
   * Whether the ceiling binds a superadmin as well. Off, matching the journal's
   * grace period: the account that can do anything is the one that fixes what the
   * rule got wrong.
   */
  limitAppliesToSuperadmins: z.boolean().default(false),
});

export type TaskDueSettings = z.infer<typeof taskDueSettingsSchema>;

/** The ceiling for one priority, in days. Keeps the four field names in one place. */
export function dueDaysFor(
  settings: TaskDueSettings,
  priority: "low" | "normal" | "high" | "urgent",
): number {
  if (priority === "low") return settings.lowDays;
  if (priority === "high") return settings.highDays;
  if (priority === "urgent") return settings.urgentDays;
  return settings.normalDays;
}

export const pointsLockSettingsSchema = z.object({
  /**
   * Close points for a period: an entry whose points-date (a work log's report date, an
   * issue's — like the ledger — report date) is on or before this date is frozen. Its
   * points cannot be re-scored or rejected. Blank means no lock. A status change still
   * re-opens an entry for re-evaluation, and a superadmin can always override.
   * Format YYYY-MM-DD.
   */
  lockedThrough: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Expected YYYY-MM-DD")
    .default(""),
});
export type PointsLockSettings = z.infer<typeof pointsLockSettingsSchema>;

// --- backups ---
export const BACKUP_FREQUENCIES = ["off", "daily", "weekly", "monthly"] as const;
export const backupScheduleSchema = z.object({
  /** How often the scheduled backup runs — `off` disables it (manual only). */
  frequency: z.enum(BACKUP_FREQUENCIES).default("off"),
  /** Delete backups of this kind older than this many days. 0 keeps them all. */
  retentionDays: z.number().int().min(0).max(3650).default(30),
});
export type BackupSchedule = z.infer<typeof backupScheduleSchema>;

// --- storage / attachments ---
export const uploadLimitsSchema = z.object({
  /**
   * The largest single file, in megabytes — this organisation's policy.
   *
   * `STORAGE_MAX_UPLOAD_MB` is a separate, harder ceiling that cuts a request off
   * as it streams, to protect the server's memory. That one is infrastructure and
   * always wins; raising this above it will not accept bigger files. A client-side
   * check is a courtesy to the user and never the limit either.
   */
  maxFileSizeMb: z.number().int().min(1).max(1024).default(25),
  /** How many files one thing may carry. Keeps a report from becoming a folder. */
  maxFilesPerOwner: z.number().int().min(1).max(200).default(20),
  /**
   * The content types accepted, as an allowlist. An allowlist and not a blocklist:
   * a blocklist is a promise to have thought of every dangerous type, and nobody
   * has. Empty means "accept anything", which is a decision an admin can make
   * knowingly — it is not the default.
   */
  allowedTypes: z
    .array(z.string())
    .default([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "application/pdf",
      "text/plain",
      "text/csv",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]),
});

export type UploadLimits = z.infer<typeof uploadLimitsSchema>;

// --- logging ---
export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace"] as const;
export const logLevelSchema = z.enum(LOG_LEVELS);
export type LogLevel = z.infer<typeof logLevelSchema>;

export const logSinksSchema = z.object({
  console: z.boolean().default(true),
  file: z.boolean().default(false),
  database: z.boolean().default(true),
});

/**
 * The areas that tag their log lines with a `feature`, offered as suggestions
 * when adding an override.
 *
 * Suggestions rather than a closed list: the override map is keyed by a plain
 * string on purpose, so a feature added tomorrow can be turned up today without
 * waiting for a release. But an operator faced with an empty box and the words
 * "Feature name" has to already know the answer, which is a poor way to learn it.
 *
 * Keep this in step with the `feature:` values the API actually logs.
 */
export const LOG_FEATURES = [
  "api",
  "auth",
  "backups",
  "client",
  "debug",
  "email",
  "maintenance",
  "notifications",
  "reminders",
  "routine-award",
] as const;

export const logLevelsSchema = z.object({
  default: logLevelSchema.default("info"),
  /** Per-feature overrides, e.g. `{ "auth": "debug" }`. */
  features: z.record(z.string(), logLevelSchema).default({}),
});

export const logRetentionSchema = z.object({
  databaseDays: z.number().int().min(1).max(3650).default(30),
  fileDays: z.number().int().min(1).max(3650).default(14),
});

export const logBufferSchema = z.object({
  /** Buffer log lines in Redis and flush them to the log DB asynchronously. */
  enabled: z.boolean().default(false),
  batchSize: z.number().int().min(1).max(1000).default(200),
});

export const LOG_BUFFER: SettingDef<typeof logBufferSchema> = {
  namespace: "logging",
  key: "buffer",
  schema: logBufferSchema,
  userOverridable: false,
  description: "Buffer logs through Redis instead of writing to the log database inline",
};

export const LOG_SINKS: SettingDef<typeof logSinksSchema> = {
  namespace: "logging",
  key: "sinks",
  schema: logSinksSchema,
  userOverridable: false,
  description: "Which log sinks are enabled (console, rotating file, log database)",
};

export const LOG_LEVEL_SETTINGS: SettingDef<typeof logLevelsSchema> = {
  namespace: "logging",
  key: "levels",
  schema: logLevelsSchema,
  userOverridable: false,
  description: "Default log level and per-feature overrides",
  keyOptions: { features: LOG_FEATURES },
};

/**
 * How long the outbound message log is kept, per channel.
 *
 * Per channel because the rows are not worth the same. An email row carries the
 * provider's own refusal — "API key not authorized for this domain" — which is
 * the evidence somebody needs weeks later; a WhatsApp line that mirrored a bell
 * notification is noise after a fortnight.
 *
 * There is no "forever": a busy installation writes one row per person per
 * notification, and unbounded is how a table grows until somebody notices in a
 * year. 0 switches a channel's log off — nothing is written for it at all.
 */
export const messageRetentionSchema = z.object({
  email: z.number().int().min(0).max(3650).default(90),
  mobile: z.number().int().min(0).max(3650).default(30),
  whatsapp: z.number().int().min(0).max(3650).default(30),
  telegram: z.number().int().min(0).max(3650).default(30),
  discord: z.number().int().min(0).max(3650).default(30),
  /**
   * Overrides for particular kinds and notification types, keyed the way the
   * message log stores them: a kind (`invite`, `password-reset`) or a notification
   * type (`notification:downtime.opened`).
   *
   * A record rather than a fixed object, for the same reason the notification
   * matrix is one: adding a type to the catalogue must not require migrating a
   * stored value. Anything absent falls back to its channel's number.
   *
   * The reason to have it at all: a routine reminder is noise after a week, while
   * a two-factor reset or a password reset is evidence and should outlive it —
   * and those can sit on the same channel.
   */
  perType: z.record(z.string(), z.number().int().min(0).max(3650)).default({}),
});
export type MessageRetention = z.infer<typeof messageRetentionSchema>;

/**
 * What a per-type retention override may be keyed by.
 *
 * The kinds the message log records, plus `notification:<type>` for every type in
 * the catalogue — the same strings the sweep matches on, so what an operator picks
 * is what the job compares. Derived from the catalogue rather than typed out, so a
 * notification type added tomorrow is offered without anybody remembering.
 */
export const MESSAGE_RETENTION_KEYS: readonly string[] = [
  "password-reset",
  "invite",
  "two-factor-reset",
  "verification-code",
  "notification",
  "test",
  ...ALL_NOTIFICATION_TYPES.map((type) => `notification:${type}`),
];

export const MESSAGE_RETENTION: SettingDef<typeof messageRetentionSchema> = {
  namespace: "messages",
  key: "retention",
  schema: messageRetentionSchema,
  userOverridable: false,
  description:
    "How long the record of sent messages is kept — per channel, and per kind where a channel is too blunt",
  // Suggestions for the per-type overrides, so an operator is not faced with an
  // empty box and the words "Type name". The kinds, and every notification type,
  // spelled exactly as the log stores them.
  keyOptions: { perType: MESSAGE_RETENTION_KEYS },
};

export const LOG_RETENTION: SettingDef<typeof logRetentionSchema> = {
  namespace: "logging",
  key: "retention",
  schema: logRetentionSchema,
  userOverridable: false,
  description: "How long logs are kept, per sink",
};

// --- ui ---
/** The eight seeded palettes; each is a CSS variable set selected by `data-theme`. */
export const THEME_PALETTES = [
  "aurora",
  "ocean",
  "forest",
  "sunset",
  "ember",
  "orchid",
  "citrus",
  "graphite",
] as const;
export type ThemePalette = (typeof THEME_PALETTES)[number];

export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const themeSettingsSchema = z.object({
  palette: z.enum(THEME_PALETTES).default("aurora"),
  mode: z.enum(THEME_MODES).default("system"),
});

export type ThemeSettings = z.infer<typeof themeSettingsSchema>;

export const UI_THEME: SettingDef<typeof themeSettingsSchema> = {
  namespace: "ui",
  key: "theme",
  schema: themeSettingsSchema,
  userOverridable: true,
  description: "Colour palette and light/dark mode (admins set the org default)",
};

/** Row height. Purely presentational: the API never sees it. */
export const TABLE_DENSITIES = ["comfortable", "compact"] as const;
export type TableDensity = (typeof TABLE_DENSITIES)[number];

export const tableDefaultsSchema = z.object({
  /** Rows per page used when a request omits `pageSize`. */
  pageSize: pageSizeSchema.default(DEFAULT_PAGE_SIZE),
  density: z.enum(TABLE_DENSITIES).default("comfortable"),
});

export type TableDefaults = z.infer<typeof tableDefaultsSchema>;

/**
 * Which columns each table hides, per person.
 *
 * Keyed by the table's resource name, holding the column ids that are **hidden** —
 * the absent case is then "show everything", which is what a new table and a new
 * person should both get without anybody writing a default.
 *
 * A user setting rather than `localStorage`, unlike the schedule grid's zoom: this
 * codebase keeps screen-shaped preferences in the browser and account-shaped ones
 * on the server, and which columns you care about is not a property of the monitor
 * you are sitting at. It also matters that a plant machine is shared — "preserved
 * for each user" has to mean the account, not whoever used the browser last.
 */
export const tableColumnsSchema = z.record(z.string(), z.array(z.string()));
export type TableColumns = z.infer<typeof tableColumnsSchema>;

export const TABLE_COLUMNS: SettingDef<typeof tableColumnsSchema> = {
  namespace: "ui",
  key: "tableColumns",
  schema: tableColumnsSchema,
  userOverridable: true,
  description: "Per table, the columns a person has hidden",
};

/**
 * How one table is set up: which columns are hidden, how it is sorted, and what it
 * is filtered by.
 *
 * Asked for from use: "you can allow me to set this for all users in settings or
 * some dedicated menu and also to the users that stays throut the logins as well. If
 * user do not have custom preferances it should follow what I have set in global
 * settings for that table. Also same for the filters and sorting for all tables."
 *
 * One setting holding all three rather than three settings: they are one answer to
 * "how should this table look when I open it", and split across three records they
 * would drift apart — a global default sorted by date with a person's own columns is
 * a view nobody chose.
 *
 * The inheritance is per table, not per setting. The whole record is *not* resolved
 * as one value: a person who arranged the journal has said nothing about tasks, and
 * a blanket override would silently opt them out of every default an administrator
 * later sets. The API returns both the person's record and the organisation's, and
 * they are merged a table at a time.
 *
 * Filters persist across logins here, which reverses what the browser session
 * storage was chosen for ("a filter is part of what somebody is doing right now").
 * Asked for explicitly, and it is the right call for a default somebody curates:
 * this is the shape the table opens in, not a half-typed search.
 */
export const tableViewSchema = z.object({
  /** Column ids that are hidden. Absent means the table's own default applies. */
  hidden: z.array(z.string()).optional(),
  /** A column id the API knows how to sort by. Null leaves the table's own order. */
  sortBy: z.string().nullable().optional(),
  sortDir: sortDirSchema.optional(),
  filters: z.array(filterSchema).optional(),
});
export type TableView = z.infer<typeof tableViewSchema>;

export const tableViewsSchema = z.record(z.string(), tableViewSchema);
export type TableViews = z.infer<typeof tableViewsSchema>;

export const TABLE_VIEWS: SettingDef<typeof tableViewsSchema> = {
  namespace: "ui",
  key: "tableViews",
  schema: tableViewsSchema,
  userOverridable: true,
  description:
    "Per table, how it opens: hidden columns, sorting and filters. An administrator's value is the default for anyone who has not arranged that table themselves",
};

export const TABLE_DEFAULTS: SettingDef<typeof tableDefaultsSchema> = {
  namespace: "ui",
  key: "tableDefaults",
  schema: tableDefaultsSchema,
  userOverridable: true,
  description:
    "Default rows per page and row density for tables (admins set the default; users may override)",
};

/**
 * Save confirmations.
 *
 * Saving an edit used to return you to the index, which was its own confirmation —
 * crude, but you knew it had worked. Now an edit stays where it is, so something
 * has to say so, and on a long form an inline message can be off-screen.
 *
 * Configurable because a notification that appears without being asked for is a
 * matter of taste: some people find them reassuring and some find them noise, and
 * the corner they appear in collides with different things on different screens.
 */
export const TOAST_POSITIONS = ["top-right", "bottom-right", "bottom-center"] as const;
export type ToastPosition = (typeof TOAST_POSITIONS)[number];

/** Seconds before a toast fades. 0 means it waits to be dismissed. */
export const TOAST_DURATIONS = [2, 4, 8, 0] as const;

export const toastSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  position: z.enum(TOAST_POSITIONS).default("bottom-right"),
  seconds: z.number().int().min(0).max(60).default(4),
});

export type ToastSettings = z.infer<typeof toastSettingsSchema>;

export const UI_TOASTS: SettingDef<typeof toastSettingsSchema> = {
  namespace: "ui",
  key: "toasts",
  schema: toastSettingsSchema,
  userOverridable: true,
  description:
    "Whether a save shows a brief confirmation, where it appears, and how long it stays " +
    "(admins set the default; users may override)",
};

/** What a menu group does once you have gone to a page in another. */
export const MENU_GROUP_MODES = ["auto_close", "stay_open"] as const;
export type MenuGroupMode = (typeof MENU_GROUP_MODES)[number];

export const menuSettingsSchema = z.object({
  groups: z.enum(MENU_GROUP_MODES).default("auto_close"),
});
export type MenuSettings = z.infer<typeof menuSettingsSchema>;

export const UI_MENU: SettingDef<typeof menuSettingsSchema> = {
  namespace: "ui",
  key: "menu",
  schema: menuSettingsSchema,
  userOverridable: true,
  description:
    "Whether groups in the side menu close by themselves or stay open once opened " +
    "(admins set the default; users may override)",
};

// --- debug ---
export const debugModeSchema = z.object({
  enabled: z.boolean().default(false),
  /** Auto-expiry; null means "until switched off" (only used for the default). */
  expiresAt: z.string().datetime().nullable().default(null),
});

export type DebugMode = z.infer<typeof debugModeSchema>;

/** Debug is active only while enabled AND not past its expiry. */
export function isDebugActive(mode: DebugMode, now: Date = new Date()): boolean {
  if (!mode.enabled) return false;
  if (!mode.expiresAt) return true;
  return new Date(mode.expiresAt) > now;
}

export const DEBUG_MODE: SettingDef<typeof debugModeSchema> = {
  namespace: "debug",
  key: "mode",
  schema: debugModeSchema,
  userOverridable: true,
  description: "Verbose request debugging; auto-expires",
};

/**
 * Whether the shipped roles are in force.
 *
 * An installation that describes its own access from scratch does not want fifty
 * system roles cluttering every picker — but deleting them is not the answer, since
 * they cannot be deleted and, more to the point, the decision has to be reversible.
 *
 * Off means: the shipped roles are not offered, are shown as disabled where a group
 * already holds one, and **stop conferring permissions**. Nothing is deleted — the
 * group↔role rows stay exactly as they are, so turning it back on restores every
 * grant. That is what makes the switch safe to try.
 *
 * The Superadmin *group* bypasses roles entirely, so whoever turns it off can always
 * turn it back on.
 */
export const systemRolesSchema = z.object({
  enabled: z.boolean().default(true),
});

export const SYSTEM_ROLES_SETTING: SettingDef<typeof systemRolesSchema> = {
  namespace: "access",
  key: "systemRoles",
  schema: systemRolesSchema,
  userOverridable: false,
  description:
    "Whether the shipped system roles grant anything. Turning them off hides them from " +
    "the pickers and stops them conferring permissions; no assignment is deleted, so " +
    "turning them back on restores every grant.",
};

/**
 * Whether two-factor is compulsory, and how long people get to enrol.
 *
 * A **floor, never a ceiling**: a group may require it where the installation does
 * not, and a company may require it where neither does, but nothing waives a
 * requirement somebody else imposed. Precedence rules that let one level cancel
 * another end in an argument about which level won.
 *
 * `graceDays` is the part that stops this being cruel. Turning the requirement on
 * with no grace locks out everybody who has not enrolled, mid-shift, at once. The
 * countdown runs from when the requirement first applied **to that person**, not
 * from when the switch was flipped — otherwise somebody added to a required group
 * months later is locked out on their first day.
 */
export const twoFactorSettingsSchema = z.object({
  /** `required` makes it compulsory for everybody in the installation. */
  mode: z.enum(["optional", "required"]).default("optional"),
  /**
   * Superadmins hold every permission on the server, so "compulsory for everyone
   * except the account that can do anything" is the wrong default. Its own flag
   * rather than an implication, so the choice is visible.
   */
  requireForSuperadmins: z.boolean().default(false),
  /** Days to enrol before the requirement bites. 0 = immediately. */
  graceDays: z.number().int().min(0).max(90).default(7),
});

export const TWO_FACTOR_SETTINGS: SettingDef<typeof twoFactorSettingsSchema> = {
  namespace: "auth",
  key: "twoFactor",
  schema: twoFactorSettingsSchema,
  userOverridable: false,
  // A company may raise the bar for its own people; the service refuses an attempt
  // to lower one the installation has set.
  companyOverridable: true,
  description:
    "Whether two-factor authentication is compulsory, for superadmins as well, and how many days people have to enrol before it is enforced",
};

/**
 * What colour a day off, a leave day and a public holiday are on the calendar.
 *
 * Hardcoded until now, which meant the three codes people scan for hardest were the
 * three nobody could change. They take the same palette as the shifts, so a month is
 * one visual language rather than "shifts have colours and states have opinions".
 *
 * Company-overridable: which colour means leave is a local convention, and two
 * companies on one server may reasonably disagree.
 */
export const scheduleStateColorsSchema = z.object({
  /** A day off should read as "nothing happening", not as an event. */
  off: shiftColorSchema.default("slate"),
  /**
   * Dark by default for both, and light for a day off — which is the whole point of
   * having two shades. A month is mostly ordinary shifts in pale colours; leave and a
   * public holiday are the exceptions somebody scans for, so they are the ones that
   * should stop the eye.
   */
  leave: shiftColorSchema.default("red-dark"),
  holiday: shiftColorSchema.default("teal-dark"),
});

export type ScheduleStateColors = z.infer<typeof scheduleStateColorsSchema>;

export const SCHEDULE_STATE_COLORS: SettingDef<typeof scheduleStateColorsSchema> = {
  namespace: "shifts",
  key: "stateColors",
  schema: scheduleStateColorsSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "The calendar colours for a day off (W/O), leave (L) and a public holiday (PH)",
};

export const PASSWORD_POLICY: SettingDef<typeof passwordPolicySchema> = {
  namespace: "auth",
  key: "passwordPolicy",
  schema: passwordPolicySchema,
  userOverridable: false,
  description: "Password length, complexity, expiry, and reuse rules",
};

export const SESSION_SETTINGS: SettingDef<typeof sessionSettingsSchema> = {
  namespace: "auth",
  key: "session",
  schema: sessionSettingsSchema,
  userOverridable: false,
  description: "Session lifetime and refresh interval",
};

export const AUTH_RATE_LIMIT: SettingDef<typeof authRateLimitSchema> = {
  namespace: "auth",
  key: "rateLimit",
  schema: authRateLimitSchema,
  userOverridable: false,
  description: "Rate limits applied to credential endpoints",
};

/**
 * Whether people may reset their own password.
 *
 * This governs the **flow**, not the email. Switching off only the message would
 * leave somebody pressing a button, being told to check their inbox, and waiting
 * for something that was never sent — worse than a plain refusal.
 *
 * So with it off: the endpoint refuses and says who to ask, the "Forgot password?"
 * link is not drawn, and the attempt is audited.
 *
 * It does **not** stop invitations. An invitation is issued through the same
 * mechanism (`sendSetPasswordLink` calls better-auth's requestPasswordReset), so
 * this is enforced on the public self-service route only — otherwise turning it
 * off would silently stop new people being able to join.
 */
export const passwordResetSchema = z.object({
  allowSelfService: z.boolean().default(true),
});
export type PasswordResetSettings = z.infer<typeof passwordResetSchema>;

export const PASSWORD_RESET: SettingDef<typeof passwordResetSchema> = {
  namespace: "auth",
  key: "passwordReset",
  schema: passwordResetSchema,
  userOverridable: false,
  description: "Whether people may reset their own password from the login screen",
};

export const INVITE_SETTINGS: SettingDef<typeof inviteSettingsSchema> = {
  namespace: "auth",
  key: "invite",
  schema: inviteSettingsSchema,
  userOverridable: false,
  description: "How long a user invitation stays valid",
};

/**
 * A master tap per kind of transactional message, above everything else.
 *
 * There are only five, which is why "every type" is achievable rather than a
 * slogan. All default **on**, so nothing changes until somebody turns something
 * off, and each says plainly what switching it off costs:
 *
 *   passwordReset    — see `auth.allowPasswordReset`: the switch that matters is
 *                      the flow, not the message. This one only silences the mail,
 *                      which on its own would leave somebody waiting for an email
 *                      that was never sent.
 *   invite           — invitations must then be handed over in person.
 *   twoFactorReset   — clearing somebody's second factor happens silently.
 *   verificationCode — a channel cannot be verified, so it cannot be used.
 *   notification     — the bell still works; email and messaging stop. This sits
 *                      *above* the notification matrix, for an installation that
 *                      wants Reportly to send nothing at all.
 */
export const transactionalMessagesSchema = z.object({
  passwordReset: z.boolean().default(true),
  invite: z.boolean().default(true),
  twoFactorReset: z.boolean().default(true),
  verificationCode: z.boolean().default(true),
  notification: z.boolean().default(true),
});
export type TransactionalMessages = z.infer<typeof transactionalMessagesSchema>;

export const TRANSACTIONAL_MESSAGES: SettingDef<typeof transactionalMessagesSchema> = {
  namespace: "channels",
  key: "transactional",
  schema: transactionalMessagesSchema,
  userOverridable: false,
  description: "Which kinds of message Reportly is allowed to send at all",
};

/**
 * The civil day the installation runs on.
 *
 * Everything a person sees in a browser already follows their own clock — the day
 * windows are computed there and sent with the request. But the server has plenty
 * of days of its own to decide, with nobody's browser present: which day a routine
 * occurrence belongs to, which day points were earned on, when a month closes. All
 * of those read the *container's* clock, which is UTC, so an installation at
 * +05:30 spent every night between midnight and 05:30 filing work under yesterday.
 *
 * An IANA name (`Asia/Kolkata`, `Europe/London`), because an offset alone cannot
 * know about summer time. Validated against the runtime's own timezone database
 * rather than a list shipped here, which would age.
 */
export const timezoneSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .refine(
      (value) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      },
      { message: "Not a timezone this system knows — use an IANA name like Asia/Kolkata" },
    )
    .default("UTC"),
});
export type TimezoneSettings = z.infer<typeof timezoneSchema>;

export const TIMEZONE: SettingDef<typeof timezoneSchema> = {
  namespace: "general",
  key: "timezone",
  schema: timezoneSchema,
  userOverridable: false,
  // A group with sites in two countries has two working days, and the routine
  // that rolls over at midnight should roll over at each site's midnight.
  companyOverridable: true,
  description: "The working day the server counts by — routines, points and month ends",
  // Chosen from a list, not typed: "Asia/Kolkata" is easy to get slightly wrong,
  // and a zone the runtime does not know is refused on save — which is a poor way
  // to learn how it is spelled.
  optionSource: { name: "timezones" },
};

/**
 * Whether the journal offers a second kind of entry beside a breakdown.
 *
 * An entry has a work-log timeline of its own — who did what, and when — so a
 * separate `work` kind only ever meant "nothing broke here". Two different things
 * shared the words "work log", and people filing ordinary work ended up with
 * entries labelled Kind: WorkLog without meaning to.
 *
 * Off: everything filed is a breakdown, and the chooser is not drawn. On: the
 * second kind returns, called **Planned work** so it no longer collides with the
 * timeline every entry has.
 *
 * A switch rather than a deletion, because the distinction may be wanted again and
 * the stored value has not changed — only what the screen offers.
 */
export const plannedWorkSchema = z.object({
  enabled: z.boolean().default(false),
});
export type PlannedWorkSettings = z.infer<typeof plannedWorkSchema>;

export const PLANNED_WORK: SettingDef<typeof plannedWorkSchema> = {
  namespace: "journal",
  key: "plannedWork",
  schema: plannedWorkSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Offer 'Planned work' as a second kind of entry beside a breakdown",
};

/**
 * The most any single task may be worth.
 *
 * A ceiling on the number people put on their own tasks, not a ceiling on what an
 * entry pays: the task's own number is what an entry filed against it may pay, and
 * this stops that number being a thousand. Asked for exactly that way — "lets say
 * we need top cap of any task to be 100 but user can decide for each task how much
 * point should be given".
 *
 * It replaced a setting that capped task-derived entries regardless of the task,
 * which became a second ceiling saying a different thing once tasks carried their
 * own. Two answers to "what is this worth" is one too many.
 */
export const taskPointsSchema = z.object({
  maxPoints: z.number().min(0).multipleOf(0.5).default(100),
});
export type TaskPointsSettings = z.infer<typeof taskPointsSchema>;

export const TASK_POINTS: SettingDef<typeof taskPointsSchema> = {
  namespace: "tasks",
  key: "points",
  schema: taskPointsSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "The most any single task may be worth",
};

export const CHANNEL_PROVIDERS: SettingDef<typeof channelProvidersSchema> = {
  namespace: "channels",
  key: "providers",
  schema: channelProvidersSchema,
  userOverridable: false,
  description: "Providers that deliver verification codes to SMS, WhatsApp, Telegram and Discord",
};

export const CHANNEL_VERIFICATION: SettingDef<typeof channelVerificationSchema> = {
  namespace: "channels",
  key: "verification",
  schema: channelVerificationSchema,
  userOverridable: false,
  description: "Verification code length, lifetime, attempt limit and resend cooldown",
};

export const NOTIFICATION_DELIVERY: SettingDef<typeof notificationDeliverySchema> = {
  namespace: "notifications",
  key: "delivery",
  schema: notificationDeliverySchema,
  userOverridable: false,
  description: "Which channels notifications may use at all, and how long read ones are kept",
};

/**
 * Which channels each notification type is allowed to use — the outer bound on
 * every user's own preference.
 *
 * Declared here so writes go through the same validation and cache invalidation
 * as every other setting, but the generated form cannot render it: a record of
 * twenty-odd types against six channels is a matrix, and a matrix drawn as a
 * key/value list is unusable. The Settings page gives this namespace its own
 * renderer, as `debug` already does.
 */
export const NOTIFICATION_MATRIX: SettingDef<typeof notificationMatrixSchema> = {
  namespace: "notifications",
  key: "matrix",
  schema: notificationMatrixSchema,
  userOverridable: false,
  description: "Per notification type, the channels users are permitted to receive it on",
};

/**
 * Types this installation has decided are a record rather than a job.
 *
 * Demote only — the catalogue says what a type is at most, and a local decision can
 * only make it quieter. Same ceiling principle as the channel matrix above, and the
 * same renderer draws both.
 */
export const NOTIFICATION_LANE_OVERRIDES: SettingDef<typeof notificationLaneOverridesSchema> = {
  namespace: "notifications",
  key: "lanes",
  schema: notificationLaneOverridesSchema,
  userOverridable: false,
  description: "Notification types moved out of the bell's count and into Activity",
};

/**
 * Telling a person's managers when they have gone quiet.
 *
 * Asked for from use: "need notification for such users to his all upper managers
 * and those needs to be configurable channels of notifications."
 *
 * **Off by default.** An installation that has not decided what "quiet" means for
 * its own people should not start mailing managers about them, and the first run on
 * an established database would otherwise post about everybody who was ever on leave.
 */
export const inactivityAlertSchema = z.object({
  enabled: z.boolean().default(false),
  /** A person is quiet once they have logged nothing for this many days. */
  afterDays: z.number().int().min(1).max(365).default(7),
  /**
   * Which kinds of activity count as logging something. Empty means all of them.
   *
   * The same list the Gone quiet report filters by, and for the same reason:
   * somebody doing their routines and filing no entries is a different problem from
   * somebody doing nothing, and an alert that counts any activity hides them.
   */
  kinds: z.array(z.enum(["journal", "tasks", "routines", "parts"])).default([]),
  /**
   * How far up that person's line the alert climbs.
   *
   * Its own number rather than the global `uplineDepth`, which defaults to one
   * because a filing at the bottom of a deep organisation should not land on a
   * director. Silence is the opposite case — it is exactly what somebody further up
   * wants to know, and the ask was "his all upper managers".
   */
  uplineDepth: z.number().int().min(1).max(6).default(3),
});
export type InactivityAlertSettings = z.infer<typeof inactivityAlertSchema>;

export const INACTIVITY_ALERTS: SettingDef<typeof inactivityAlertSchema> = {
  namespace: "notifications",
  key: "inactivity",
  schema: inactivityAlertSchema,
  userOverridable: false,
  description: "Tell a person's managers when they have logged nothing for a while",
};

export const PARTS_MODULE: SettingDef<typeof partsModuleSchema> = {
  namespace: "parts",
  key: "module",
  schema: partsModuleSchema,
  userOverridable: false,
  // The first setting to use the company scope, and the reason it exists: whether
  // a tenant refills cartridges is the tenant's business, not the installation's.
  companyOverridable: true,
  description:
    "Cartridge tracking: whether this company uses it, and how soon a failed part reverses its points",
};

/**
 * On by default, unlike every other switch: typing a device in is how the register
 * has always been filled, and an upgrade must not take that away.
 */
export const deviceEntrySchema = featureSwitchSchema.extend({
  enabled: z.boolean().default(true),
});

export const DEVICE_ENTRY_FEATURE: SettingDef<typeof deviceEntrySchema> = {
  namespace: "devices",
  key: "manualEntry",
  schema: deviceEntrySchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether devices may be added by hand or from a spreadsheet",
};

/** On by default as well: it only opens what the menu already offers. */
export const pageSearchSchema = featureSwitchSchema.extend({
  enabled: z.boolean().default(true),
});

export const PAGE_SEARCH_FEATURE: SettingDef<typeof pageSearchSchema> = {
  namespace: "ui",
  key: "pageSearch",
  schema: pageSearchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether people can find and open any page from the top bar or with Ctrl+K",
};

export const DEVICE_SYNC_FEATURE: SettingDef<typeof featureSwitchSchema> = {
  namespace: "devices",
  key: "sync",
  schema: featureSwitchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether the device register is filled from Snipe-IT",
};

export const PRINT_LOG_FEATURE: SettingDef<typeof featureSwitchSchema> = {
  namespace: "devices",
  key: "printLog",
  schema: featureSwitchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether printer page counters are recorded every day",
};

export const STORAGE_LOG_FEATURE: SettingDef<typeof featureSwitchSchema> = {
  namespace: "devices",
  key: "storageLog",
  schema: featureSwitchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether the space used on storage volumes is recorded every day",
};

export const ISP_FEATURE: SettingDef<typeof featureSwitchSchema> = {
  namespace: "isp",
  key: "monitoring",
  schema: featureSwitchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether internet links are watched and their outages logged",
};

export const ISP_ALERTS: SettingDef<typeof ispAlertsSchema> = {
  namespace: "isp",
  key: "alerts",
  schema: ispAlertsSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "When to chase a missing service request and an expiring plan",
};

export const PACK_EXPORT_FEATURE: SettingDef<typeof featureSwitchSchema> = {
  namespace: "pack",
  key: "export",
  schema: featureSwitchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether the management pack's figures can be exported as a data file",
};

export const PACK_EXPORT_CHOICE: SettingDef<typeof packExportChoiceSchema> = {
  namespace: "ui",
  key: "packExport",
  schema: packExportChoiceSchema,
  userOverridable: true,
  description: "What a person last chose to put in the management pack's data file",
};

export const MEMOS_FEATURE: SettingDef<typeof featureSwitchSchema> = {
  namespace: "memos",
  key: "enabled",
  schema: featureSwitchSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "Whether managers can issue written memos to their people",
};

export const MEMO_SETTINGS: SettingDef<typeof memoSettingsSchema> = {
  namespace: "memos",
  key: "rules",
  schema: memoSettingsSchema,
  userOverridable: false,
  companyOverridable: true,
  description: "What a memo can be about, and when an unread one is chased",
};

export const APPRAISAL_SETTINGS: SettingDef<typeof appraisalSettingsSchema> = {
  namespace: "reports",
  key: "appraisal",
  schema: appraisalSettingsSchema,
  userOverridable: false,
  description: "How report points roll up the reporting line",
};

export const REPORT_ENTRY_SETTINGS: SettingDef<typeof reportEntrySettingsSchema> = {
  namespace: "reports",
  key: "entry",
  schema: reportEntrySettingsSchema,
  userOverridable: false,
  description: "The grace period for filing a report — how many days late an entry may be dated",
};

export const TASK_DUE_SETTINGS: SettingDef<typeof taskDueSettingsSchema> = {
  namespace: "tasks",
  key: "dueDates",
  schema: taskDueSettingsSchema,
  userOverridable: false,
  companyOverridable: true,
  description:
    "How far ahead a task may be due, by priority — a due date is always required, and one beyond its priority's ceiling is refused",
};

export const POINTS_LOCK_SETTINGS: SettingDef<typeof pointsLockSettingsSchema> = {
  namespace: "reports",
  key: "lock",
  schema: pointsLockSettingsSchema,
  userOverridable: false,
  description:
    "Close points for a period — entries up to this date can no longer be re-scored (YYYY-MM-DD; blank = off)",
};

export const DATABASE_BACKUP_SETTINGS: SettingDef<typeof backupScheduleSchema> = {
  namespace: "backups",
  key: "database",
  schema: backupScheduleSchema,
  userOverridable: false,
  description: "How often the database is backed up automatically, and how long to keep the dumps",
};

export const FILES_BACKUP_SETTINGS: SettingDef<typeof backupScheduleSchema> = {
  namespace: "backups",
  key: "files",
  schema: backupScheduleSchema,
  userOverridable: false,
  description:
    "How often uploaded files are backed up automatically, and how long to keep the archives",
};

export const UPLOAD_LIMITS: SettingDef<typeof uploadLimitsSchema> = {
  namespace: "storage",
  key: "uploads",
  schema: uploadLimitsSchema,
  userOverridable: false,
  description: "Attachment size cap, how many files one record may carry, and the accepted types",
};

export const ALL_SETTING_DEFS: readonly SettingDef[] = [
  PASSWORD_POLICY,
  SESSION_SETTINGS,
  AUTH_RATE_LIMIT,
  PASSWORD_RESET,
  PLANNED_WORK,
  TASK_POINTS,
  TASK_DUE_SETTINGS,
  TIMEZONE,
  TRANSACTIONAL_MESSAGES,
  INVITE_SETTINGS,
  CHANNEL_PROVIDERS,
  CHANNEL_VERIFICATION,
  NOTIFICATION_DELIVERY,
  INACTIVITY_ALERTS,
  NOTIFICATION_LANE_OVERRIDES,
  NOTIFICATION_MATRIX,
  PARTS_MODULE,
  DEVICE_ENTRY_FEATURE,
  PAGE_SEARCH_FEATURE,
  DEVICE_SYNC_FEATURE,
  PRINT_LOG_FEATURE,
  STORAGE_LOG_FEATURE,
  ISP_FEATURE,
  ISP_ALERTS,
  PACK_EXPORT_FEATURE,
  PACK_EXPORT_CHOICE,
  MEMOS_FEATURE,
  MEMO_SETTINGS,
  APPRAISAL_SETTINGS,
  REPORT_ENTRY_SETTINGS,
  POINTS_LOCK_SETTINGS,
  DATABASE_BACKUP_SETTINGS,
  FILES_BACKUP_SETTINGS,
  UPLOAD_LIMITS,
  LOG_SINKS,
  LOG_LEVEL_SETTINGS,
  MESSAGE_RETENTION,
  LOG_RETENTION,
  LOG_BUFFER,
  DEBUG_MODE,
  TABLE_COLUMNS,
  TABLE_VIEWS,
  TABLE_DEFAULTS,
  UI_THEME,
  UI_TOASTS,
  UI_MENU,
  SYSTEM_ROLES_SETTING,
  TWO_FACTOR_SETTINGS,
  SCHEDULE_STATE_COLORS,
];

export function findSettingDef(namespace: string, key: string): SettingDef | undefined {
  return ALL_SETTING_DEFS.find((d) => d.namespace === namespace && d.key === key);
}

/** The declared default for a setting (every field in every schema has one). */
export function defaultFor<S extends z.ZodTypeAny>(def: SettingDef<S>): z.infer<S> {
  return def.schema.parse({}) as z.infer<S>;
}
