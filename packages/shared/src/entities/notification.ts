// Author: Brijesh Dave <https://github.com/brijeshdave>
// Notifications: the catalogue of things worth telling somebody about, and the
// contracts for an inbox, a preference, and the admin matrix that bounds both.
//
// The catalogue is declared here once and read three ways — the API emits against
// it, the admin screen configures it, the preference screen offers it. That is the
// same arrangement as the permission list and the settings registry, and for the
// same reason: a type that exists in one place and not another is the bug this
// codebase keeps producing.
//
// It is deliberately NOT the audit action list. Audit records everything that
// happened, because the question it answers is "what changed"; a notification is
// only for what a person has to act on or would want to know. Creating a category
// is auditable and would be noise in an inbox.
import { z } from "zod";

import { CHANNELS, channelSchema, type Channel } from "@/entities/channel.js";
import { timestampsSchema, uuidSchema } from "@/entities/common.js";

/**
 * Where a notification can land.
 *
 * The bell is a delivery channel like any other, so it sits alongside the contact
 * channels rather than beside them as a special case — one matrix configures all
 * six, and the resolver has no branch for "the in-app one".
 */
export const NOTIFICATION_CHANNELS = ["inapp", ...CHANNELS] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNELS);

/** True for the five channels that need a verified destination and a provider. */
export function isContactChannel(channel: NotificationChannel): channel is Channel {
  return channel !== "inapp";
}

/** Narrow a notification channel to a contact channel, or null for in-app. */
export function asContactChannel(channel: NotificationChannel): Channel | null {
  return isContactChannel(channel) ? channelSchema.parse(channel) : null;
}

/**
 * Who receives a type.
 *
 * Declared with the type rather than passed at every call site, so the answer to
 * "who gets told when an entry is rejected" lives in one place and cannot differ
 * between the two routes that can reject one.
 *
 *   author     — whoever filed the thing
 *   assignee   — whoever it is assigned to now
 *   upline     — the reporting line above the subject, depth-capped
 *   department — everyone in the subject's department
 *   explicit   — ids the emitting call site passes (a swap partner)
 *   operators  — everyone holding a named permission, ACROSS every company
 *
 * `operators` is the only audience that ignores company, and it exists for the
 * only events that have none: a failed backup, a jammed queue. Narrowing those to
 * a tenant would silently drop the administrator who happens to be a member of a
 * different one. It arrived with its first caller, having been written and
 * removed once for having none.
 */
export const NOTIFICATION_AUDIENCES = [
  "author",
  "assignee",
  "upline",
  "department",
  "explicit",
  "operators",
] as const;
export type NotificationAudience = (typeof NOTIFICATION_AUDIENCES)[number];

/** Catalogue groupings — the section headings on both configuration screens. */
export const NOTIFICATION_CATEGORIES = [
  "journal",
  "tasks",
  "shifts",
  "routines",
  "downtime",
  // Its own heading rather than folded into "system": for a company that has the
  // module off, a whole section is easy to skip, whereas two cartridge rows
  // buried among the backup ones read as clutter nobody can switch off.
  "cartridges",
  "devices",
  "internet",
  // About a person rather than a thing they did — who has gone quiet, and who
  // should be told. Its own heading because the audience is different: these reach
  // somebody's managers, not the person themselves.
  "people",
  "system",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/**
 * Whether a notification is a job or a record.
 *
 * `action` — something is waiting on you. Assigned to you, awaiting your review, a
 * swap wanting a decision, a backup that failed.
 * `activity` — a record that something happened. A status moved, a comment landed,
 * points were awarded, a rota was published.
 *
 * Reported from use: "for in app notifications it should differ from other as
 * currently it is being cluttered with many and I am not able to find on which I
 * should be focusing." In-app defaults on for every type, deliberately, so the bell
 * is a complete record — which is right for a record and wrong for a signal. Twenty-six
 * types in one list means the thing needing an answer sits between two things that do
 * not. The lane splits the two without switching anything off.
 */
export const NOTIFICATION_LANES = ["action", "activity"] as const;
export type NotificationLane = (typeof NOTIFICATION_LANES)[number];
export const notificationLaneSchema = z.enum(NOTIFICATION_LANES);

export interface NotificationTypeDef {
  type: string;
  category: NotificationCategory;
  /**
   * Which lane the bell counts it in. Absent means `activity`: a new type is a
   * record until somebody decides it is a job, which is the safer way round — the
   * cost of a missed lane is clutter, and of a wrong one a missed instruction.
   */
  lane?: NotificationLane;
  /** What the reader sees as the row label on the preference screen. */
  label: string;
  /** What causes it, in a sentence. Shown under the label. */
  description: string;
  audience: NotificationAudience;
  /** Required when `audience` is `"operators"` — the permission that defines them. */
  permission?: string;
  /**
   * True when the event concerns the installation rather than a tenant. Such a
   * notification is stored with no company and is shown in every company context,
   * because hiding it behind whichever company happens to be selected is how an
   * operator misses a failing backup.
   */
  systemWide?: boolean;
  /**
   * Tell the person who caused it, too.
   *
   * The general rule is that nobody needs telling what they just did, and for
   * "Priya assigned you a task" that is right. It is wrong for a *failure*: the
   * person who pressed the button is precisely who needs to know it did not work.
   * A manual backup that failed notified nobody, because the only operator was
   * the actor and the actor is always excluded.
   */
  includeActor?: boolean;
  /**
   * The channels a fresh install sends on, before an administrator has chosen.
   * In-app is on everywhere (see `DEFAULT_INAPP` below); anything beyond that is
   * an opinion about what is worth an interruption.
   *
   * This only *seeds* the admin matrix. Once an administrator edits a type's row,
   * their row is the default and this stops being consulted.
   */
  defaultChannels: readonly NotificationChannel[];
}

/**
 * In-app is the floor.
 *
 * It defaults on for every type so the bell stays a complete record even for
 * someone who has switched off every outbound channel — "I never heard about it"
 * should always have an answer. It is still a default and not a lock: the admin
 * matrix can withdraw it, and a user can turn it off per type.
 */
const DEFAULT_INAPP: readonly NotificationChannel[] = ["inapp"];
const INAPP_AND_EMAIL: readonly NotificationChannel[] = ["inapp", "email"];

export const NOTIFICATION_TYPES: readonly NotificationTypeDef[] = [
  // --- journal ---
  {
    type: "journal.assigned",
    lane: "action",
    category: "journal",
    label: "An entry was assigned to you",
    description: "Somebody put a journal entry in your hands.",
    audience: "assignee",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "journal.commented",
    category: "journal",
    label: "Someone commented on your entry",
    description: "A remark was added to an entry you filed or hold.",
    audience: "author",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "journal.status-changed",
    category: "journal",
    label: "Your entry changed status",
    description: "An entry you filed moved to a different status.",
    audience: "author",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "journal.scored",
    category: "journal",
    label: "Your entry was appraised",
    description: "A reviewer scored an entry you worked on, and points were awarded.",
    audience: "author",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "journal.rejected",
    lane: "action",
    category: "journal",
    label: "Your entry was rejected",
    description: "A head of department rejected an entry, voiding its points.",
    audience: "author",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "journal.reopened",
    category: "journal",
    label: "Your entry was reopened",
    description: "An entry that had been finished was opened again.",
    audience: "author",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "journal.awaiting-review",
    lane: "action",
    category: "journal",
    label: "An entry is waiting for your review",
    description: "Somebody in your reporting line filed work that needs appraising.",
    audience: "upline",
    defaultChannels: INAPP_AND_EMAIL,
  },

  {
    type: "person.inactive",
    category: "people",
    lane: "action",
    label: "Somebody in your team has gone quiet",
    description:
      "A person you manage has logged nothing — no entries, tasks, routines or cartridge work — for longer than the installation allows.",
    audience: "upline",
    defaultChannels: INAPP_AND_EMAIL,
  },

  // --- tasks ---
  {
    type: "task.assigned",
    lane: "action",
    category: "tasks",
    label: "A task was assigned to you",
    description: "You were named on a task.",
    audience: "assignee",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "task.handover",
    lane: "action",
    category: "tasks",
    label: "A task changed hands",
    description:
      "A task was handed to you part-way through, or one you were holding was handed on.",
    audience: "assignee",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "task.regraded",
    category: "tasks",
    label: "A task of yours changed what it is worth",
    description:
      "A manager changed the points on a task you are on — what the work will earn is not what it was.",
    audience: "assignee",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "task.due-soon",
    lane: "action",
    category: "tasks",
    label: "A task of yours is due soon",
    description: "A task you hold reaches its due date within a day.",
    audience: "assignee",
    defaultChannels: DEFAULT_INAPP,
  },

  // --- routines ---
  {
    type: "routine.due-soon",
    lane: "action",
    category: "routines",
    label: "A routine of yours is due soon",
    description: "Recurring work assigned to you comes due tomorrow.",
    audience: "assignee",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "routine.overdue",
    lane: "action",
    category: "routines",
    label: "A routine of yours is overdue",
    description: "Recurring work assigned to you passed its date without a log.",
    audience: "assignee",
    defaultChannels: INAPP_AND_EMAIL,
  },

  // --- shifts ---
  {
    type: "shift.swap.requested",
    lane: "action",
    category: "shifts",
    label: "A colleague asked to swap with you",
    description: "Somebody proposed exchanging a shift with one of yours.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "shift.swap.decided",
    category: "shifts",
    label: "Your swap request was decided",
    description: "A swap you asked for was approved or refused.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "shift.schedule.published",
    category: "shifts",
    label: "A schedule was published",
    description: "Your department's roster for a period was released.",
    audience: "department",
    defaultChannels: INAPP_AND_EMAIL,
  },

  {
    type: "routine.awarded",
    category: "routines",
    label: "Routine points were awarded",
    description: "The month closed and your routine compliance was scored.",
    audience: "assignee",
    defaultChannels: DEFAULT_INAPP,
  },

  // --- cartridges ---
  {
    // The one notification in this module that somebody must not miss: their
    // score changed, and it went down. Discovering that on a leaderboard next
    // week, with no message and nothing to look at, is how a scoring scheme
    // stops being believed.
    type: "part.points-reversed",
    category: "cartridges",
    label: "Points for a service were taken back",
    description: "A part you refilled or repaired came back faulty inside the failure window.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    // Advisory, like the flag it reports. It says a part has reached the end of
    // what its maker rated it for; it does not say stop, because the technician
    // holding it has better information than the figure on the box.
    //
    // Aimed at whoever may retire a part rather than at whoever just serviced it:
    // the technician already sees the flag on the screen in front of them, and
    // scrapping is somebody else's decision. `operators` without `systemWide` is
    // the combination that means "holders of this permission, in this company" —
    // the module belongs to a tenant, unlike a failing backup.
    type: "part.over-cycle-limit",
    lane: "action",
    category: "cartridges",
    label: "A part passed its rated cycles",
    description: "A part has now had more services than its model is rated for.",
    audience: "operators",
    permission: "parts:manage",
    defaultChannels: DEFAULT_INAPP,
  },

  // --- devices ---
  {
    type: "device-sync.failed",
    lane: "action",
    category: "devices",
    label: "A Snipe-IT sync failed",
    description: "The daily sync could not finish, so the device register was left as it was.",
    audience: "operators",
    permission: "device-sync:run",
    includeActor: true,
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "device-sync.unmatched",
    lane: "action",
    category: "devices",
    label: "Snipe-IT sent names Reportly does not have",
    description: "More devices than last time carry a type, site or department with no match here.",
    audience: "operators",
    permission: "device-sync:run",
    defaultChannels: DEFAULT_INAPP,
  },

  {
    type: "print-log.missing",
    lane: "action",
    category: "devices",
    label: "Printer counters still to read today",
    description: "The hour set for the print log came and some printers had no counter yet.",
    audience: "explicit",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "print-log.overdue",
    lane: "action",
    category: "devices",
    label: "Your site's printer counters were not read",
    description: "Sent to a site's managers when the first grace period ends.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "print-log.escalated",
    lane: "action",
    category: "devices",
    label: "Printer counters still not read",
    description: "Sent to the head of the chosen department when the second grace period ends.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "storage-log.missing",
    lane: "action",
    category: "devices",
    label: "Storage figures still to record today",
    description: "The hour set for the storage log came and some volumes had no figure yet.",
    audience: "operators",
    permission: "storage-log:log",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "storage-log.threshold",
    lane: "action",
    category: "devices",
    label: "A volume is filling up",
    description: "A storage volume went past its warning or critical limit.",
    audience: "operators",
    permission: "storage-log:log",
    // Often one person records it and looks after it; they still need the reminder.
    includeActor: true,
    defaultChannels: INAPP_AND_EMAIL,
  },

  // --- internet links ---
  {
    type: "isp.down",
    lane: "action",
    category: "internet",
    label: "An internet link went down",
    description: "The monitoring tool, or somebody by hand, reported a link down.",
    audience: "operators",
    permission: "isp:log",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "isp.restored",
    category: "internet",
    label: "An internet link came back",
    description: "A link that was down is up again, with how long it was gone.",
    audience: "operators",
    permission: "isp:log",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "isp.no-sr",
    lane: "action",
    category: "internet",
    label: "A link is still down with no service request",
    description: "Nobody has raised one with the provider, or said it is not needed.",
    audience: "operators",
    permission: "isp:log",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "isp.sr",
    category: "internet",
    label: "A service request moved on",
    description: "Somebody updated, closed or reopened a request you raised or have written on.",
    audience: "explicit",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "isp.expiring",
    lane: "action",
    category: "internet",
    label: "An internet plan is about to expire",
    description: "Sent once for each expiry date, as many days ahead as the company chose.",
    audience: "operators",
    permission: "isp:manage",
    defaultChannels: INAPP_AND_EMAIL,
  },

  {
    type: "isp.silent",
    lane: "action",
    category: "internet",
    label: "A monitoring tool went quiet",
    description:
      "A webhook that should call regularly has not, so an outage could be missed. Sent once.",
    audience: "operators",
    permission: "isp:manage",
    defaultChannels: INAPP_AND_EMAIL,
  },

  // --- memos: none of these says what the memo is about ---
  {
    type: "memo.issued",
    lane: "action",
    category: "people",
    label: "You were given a memo",
    description: "Somebody you report to has issued one to you.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "memo.unread",
    lane: "action",
    category: "people",
    label: "A memo is waiting for you",
    description: "Sent once if you have not acknowledged it after a few days.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "memo.answered",
    category: "people",
    label: "Somebody answered your memo",
    description: "They acknowledged it, or replied.",
    audience: "explicit",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "memo.reply-due",
    lane: "action",
    category: "people",
    label: "Your reply to a memo is due",
    description: "Sent on the day, if you have not replied.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "memo.no-reply",
    lane: "action",
    category: "people",
    label: "Nobody replied to your memo in time",
    description: "Sent to whoever issued it, the day after the reply was due.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "memo.follow-up",
    lane: "action",
    category: "people",
    label: "Time to look at a memo again",
    description: "Sent to whoever issued it, on the day they chose.",
    audience: "explicit",
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "memo.withdrawn",
    category: "people",
    label: "A memo to you was withdrawn",
    description: "It stays on record, marked as withdrawn.",
    audience: "explicit",
    defaultChannels: DEFAULT_INAPP,
  },

  // --- system ---
  {
    type: "backup.failed",
    lane: "action",
    category: "system",
    label: "A backup failed",
    description: "A database or file backup did not complete.",
    audience: "operators",
    permission: "backups:manage",
    systemWide: true,
    // Including whoever asked for it: a backup taken by hand and failing silently
    // is how an operator ends up believing they have a backup.
    includeActor: true,
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "queue.jobs-failing",
    lane: "action",
    category: "system",
    label: "Background jobs are failing",
    description: "A queue has accumulated failed jobs since the last check.",
    audience: "operators",
    permission: "queues:view",
    systemWide: true,
    defaultChannels: INAPP_AND_EMAIL,
  },
  {
    type: "user.invited",
    category: "system",
    label: "Somebody was invited",
    description: "A new account was invited and has not signed in yet.",
    audience: "operators",
    permission: "users:create",
    systemWide: true,
    defaultChannels: DEFAULT_INAPP,
  },

  {
    type: "security.account-locked",
    lane: "action",
    category: "system",
    label: "Somebody is locked out of sign-in",
    description:
      "An account has failed sign-in enough times to be held out. Says who, and from where. The lock clears on its own; whoever holds users:manage-2fa can release it sooner.",
    // The people who can actually do something about it. Not the locked-out person:
    // they already know, and they cannot reach their bell to read it.
    audience: "operators",
    permission: "users:manage-2fa",
    // A lockout belongs to a person, not to a tenant — and the administrator who
    // can release them may well be looking at a different company.
    systemWide: true,
    defaultChannels: DEFAULT_INAPP,
  },

  {
    type: "company.deactivated",
    category: "system",
    label: "A company was deactivated",
    description:
      "A company was closed for new work: nothing can be added to it or changed in it until it is reactivated. Everything in it stays readable.",
    audience: "operators",
    permission: "companies:update",
    systemWide: true,
    // The person who pressed it needs it least, but an installation where two
    // people administer companies is exactly where this matters.
    defaultChannels: DEFAULT_INAPP,
  },

  {
    type: "security.two-factor-required",
    lane: "action",
    category: "system",
    label: "Two-factor is now required of you",
    description:
      "Somebody made two-factor authentication compulsory for an account, a company or a group you are in. Says by when it must be set up.",
    // The person who has to do something about it, and nobody else.
    audience: "explicit",
    defaultChannels: DEFAULT_INAPP,
  },

  // --- downtime ---
  {
    type: "downtime.opened",
    lane: "action",
    category: "downtime",
    label: "Downtime was opened",
    description: "An asset in your department went down.",
    audience: "department",
    defaultChannels: DEFAULT_INAPP,
  },
  {
    type: "downtime.closed",
    category: "downtime",
    label: "Downtime was closed",
    description: "An asset in your department came back.",
    audience: "department",
    defaultChannels: DEFAULT_INAPP,
  },
];

export type NotificationType = (typeof NOTIFICATION_TYPES)[number]["type"];

/** All type keys, for validating stored configuration against the catalogue. */
export const ALL_NOTIFICATION_TYPES: readonly string[] = NOTIFICATION_TYPES.map((t) => t.type);

export function findNotificationType(type: string): NotificationTypeDef | undefined {
  return NOTIFICATION_TYPES.find((t) => t.type === type);
}

/* --------------------------------- inbox ---------------------------------- */

/**
 * One notification as the bell and the list show it.
 *
 * `link` is a route, not a URL: the client is the only thing that knows its own
 * origin, and a stored absolute URL breaks the day the app moves host.
 */
export const notificationSchema = z
  .object({
    id: uuidSchema,
    type: z.string(),
    category: z.string(),
    lane: notificationLaneSchema,
    title: z.string(),
    body: z.string(),
    link: z.string().nullable(),
    entityKind: z.string().nullable(),
    entityId: z.string().nullable(),
    actorName: z.string().nullable(),
    readAt: z.string().datetime().nullable(),
  })
  .merge(timestampsSchema);
export type Notification = z.infer<typeof notificationSchema>;

/** What the bell polls for: the badge number, on its own so it stays cheap. */
/**
 * What the bell shows.
 *
 * `unread` is kept for anything still reading it, but the badge uses `needsYou` —
 * the unread things actually waiting on this person. Counting all twenty-six types
 * is what made the number meaningless: "for in app notifications... I am not able to
 * find on which I should be focusing."
 */
export const unreadCountSchema = z.object({
  unread: z.number().int().min(0),
  needsYou: z.number().int().min(0),
  activity: z.number().int().min(0),
});
export type UnreadCount = z.infer<typeof unreadCountSchema>;

export const markNotificationsReadSchema = z.object({
  /** Specific ids, or omit to mark the whole inbox read. */
  ids: z.array(uuidSchema).max(200).optional(),
});
export type MarkNotificationsRead = z.infer<typeof markNotificationsReadSchema>;

/* ------------------------------- preferences ------------------------------- */

/**
 * One user's answer for one type on one channel.
 *
 * Only overrides are stored. A (type, channel) a user has never touched follows
 * the system default, which is how "set the default for everyone" works without a
 * backfill — and how a type added to the catalogue next year arrives with a
 * sensible answer for people who signed up this year.
 */
export const notificationPreferenceSchema = z.object({
  type: z.string(),
  channel: notificationChannelSchema,
  enabled: z.boolean(),
});
export type NotificationPreference = z.infer<typeof notificationPreferenceSchema>;

export const updateNotificationPreferencesSchema = z.object({
  preferences: z.array(notificationPreferenceSchema).max(500),
});
export type UpdateNotificationPreferences = z.infer<typeof updateNotificationPreferencesSchema>;

/**
 * A row of the preference screen: what this user would receive today, and why a
 * cell they cannot use is closed to them.
 *
 * `allowed` says the admin permits it; `deliverable` says the channel is verified
 * and its provider configured. Both are sent because they are different sentences
 * on screen — "your administrator has turned this off" and "verify your mobile
 * first" — and a screen that cannot tell them apart tells the reader to fix the
 * wrong thing.
 */
export const notificationPreferenceCellSchema = z.object({
  channel: notificationChannelSchema,
  enabled: z.boolean(),
  allowed: z.boolean(),
  deliverable: z.boolean(),
  /** Whether the stored value is this user's own choice or the inherited default. */
  overridden: z.boolean(),
});

export const notificationPreferenceRowSchema = z.object({
  type: z.string(),
  category: z.string(),
  label: z.string(),
  description: z.string(),
  cells: z.array(notificationPreferenceCellSchema),
});
export type NotificationPreferenceRow = z.infer<typeof notificationPreferenceRowSchema>;

export const notificationPreferencesSchema = z.object({
  rows: z.array(notificationPreferenceRowSchema),
  /** Channels switched off system-wide are hidden entirely rather than shown dead. */
  channels: z.array(notificationChannelSchema),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

/* --------------------------- the admin matrix ------------------------------ */

/**
 * Which channels the administrator permits per type — the outer bound on every
 * user's preference.
 *
 * A record keyed by type rather than a fixed object, so adding a type to the
 * catalogue does not require a migration of the stored value. Unknown keys are
 * dropped on read (a type removed from the catalogue must not keep configuring
 * anything), and a type absent from the record falls back to its declared
 * defaults.
 */
export const notificationMatrixSchema = z
  .record(z.string(), z.array(notificationChannelSchema))
  .default({});
export type NotificationMatrix = z.infer<typeof notificationMatrixSchema>;

/**
 * The channels allowed for a type: the stored row if there is one, else the
 * type's declared defaults. Unknown types resolve to nothing rather than to
 * everything — a message with no catalogue entry has no audience either.
 */
export function allowedChannelsFor(
  type: string,
  matrix: NotificationMatrix,
): readonly NotificationChannel[] {
  const def = findNotificationType(type);
  if (!def) return [];
  return matrix[type] ?? def.defaultChannels;
}

/**
 * Administrators' demotions: types the installation has decided are a record
 * rather than a job.
 *
 * **Demote only.** An administrator may move an `action` type down into `activity`,
 * and cannot promote an `activity` type up. That is the same ceiling principle the
 * channel matrix already follows — the catalogue says what a type is at most, and a
 * local decision can only make it quieter. Promotion would let one installation's
 * configuration put things in a lane the product never meant for them, which is how
 * the lane stops meaning anything.
 */
export const notificationLaneOverridesSchema = z
  .record(z.string(), z.literal("activity"))
  .default({});
export type NotificationLaneOverrides = z.infer<typeof notificationLaneOverridesSchema>;

/** The lane a type actually sends in, once the installation has had its say. */
export function laneFor(type: string, overrides: NotificationLaneOverrides): NotificationLane {
  const def = findNotificationType(type);
  if (!def) return "activity";
  const declared = def.lane ?? "activity";
  return overrides[type] === "activity" ? "activity" : declared;
}
