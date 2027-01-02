// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links: what each one is, whether it is up, and what was done when it was not.
import { z } from "zod";

import { logDaySchema } from "@/entities/print-log.js";
import { formatDurationMinutes } from "@/format/duration.js";

export const ISP_LINK_STATUSES = ["active", "discontinued"] as const;
export const ISP_PRIORITIES = ["primary", "backup"] as const;
/** `unknown` is no signal yet. It counts as neither up nor down. */
export const ISP_STATES = ["up", "down", "unknown"] as const;
export type IspState = (typeof ISP_STATES)[number];

/**
 * What an ISP hands over that is only ever looked up, never worked with.
 *
 * One list, so the form, the import template and the page cannot drift apart.
 */
export const ISP_DETAIL_FIELDS = [
  { key: "wanSubnet", label: "WAN subnet", header: "WAN Subnet", group: "Addresses" },
  { key: "wanIp", label: "WAN CPE IP", header: "WAN CPE IP", group: "Addresses" },
  { key: "wanGateway", label: "WAN gateway", header: "WAN CPE Gateway", group: "Addresses" },
  { key: "lanSubnet", label: "LAN subnet", header: "LAN Subnet", group: "Addresses" },
  { key: "lanIp", label: "LAN IP", header: "LAN IP Main", group: "Addresses" },
  { key: "lanGateway", label: "LAN gateway", header: "LAN GW", group: "Addresses" },
  { key: "mac", label: "Registered MAC", header: "MAC Registered", group: "Addresses" },
  {
    key: "bandwidthCap",
    label: "Data limit",
    header: "Bandwidth Capping",
    group: "Account",
  },
  {
    key: "registeredEmail",
    label: "Registered email",
    header: "Registered Email Primary",
    group: "Account",
  },
  {
    key: "registeredEmail2",
    label: "Other registered email",
    header: "Registered Email Alternate",
    group: "Account",
  },
  {
    key: "registeredMobile",
    label: "Registered mobile",
    header: "Registered Mobile Primary",
    group: "Account",
  },
  {
    key: "registeredMobile2",
    label: "Other registered mobile",
    header: "Registered Mobile Alternate",
    group: "Account",
  },
  {
    key: "supportPhone",
    label: "Support phone",
    header: "Support Phone (Comma Separated)",
    group: "Support",
  },
  {
    key: "supportEmail",
    label: "Support email",
    header: "Support Emails (Comma Separated)",
    group: "Support",
  },
  { key: "supportPortal", label: "Support portal", header: "Support Portal", group: "Support" },
  { key: "srBase", label: "How to raise an SR", header: "SR Base", group: "Support" },
  { key: "rmName", label: "Relationship manager", header: "RM Name", group: "Support" },
  { key: "rmMobile", label: "Manager's mobile", header: "RM Mobile", group: "Support" },
  { key: "rmEmail", label: "Manager's email", header: "RM Email", group: "Support" },
  { key: "smName", label: "Service manager", header: "SM Name", group: "Support" },
  { key: "smMobile", label: "Service manager's mobile", header: "SM Mobile", group: "Support" },
  { key: "smEmail", label: "Service manager's email", header: "SM Email", group: "Support" },
] as const;
export type IspDetailKey = (typeof ISP_DETAIL_FIELDS)[number]["key"];
const DETAIL_KEYS = ISP_DETAIL_FIELDS.map((f) => f.key) as [IspDetailKey, ...IspDetailKey[]];

export const MONITOR_ID_LENGTH = 60;
const words = (max: number) => z.string().trim().max(max).nullable().default(null);

/** Kept encrypted, and shown only to somebody who may see them. */
export const ispCredentialsSchema = z.object({
  pppoeUser: z.string().trim().max(200).nullable(),
  pppoePassword: z.string().max(200).nullable(),
  /** Here because people write passwords in notes. */
  notes: z.string().trim().max(4000).nullable(),
});
export type IspCredentials = z.infer<typeof ispCredentialsSchema>;

export const saveIspLinkSchema = z.object({
  name: z.string().trim().min(1, "Name the link.").max(120),
  locationId: z.guid().nullable().default(null),
  status: z.enum(ISP_LINK_STATUSES).default("active"),
  provider: z.string().trim().min(1, "Who provides it?").max(120),
  linkType: words(60),
  priority: z.enum(ISP_PRIORITIES).nullable().default(null),
  bandwidthMbps: z
    .number({ message: "Type a number." })
    .positive("More than zero.")
    .max(1_000_000)
    .nullable()
    .default(null),
  connectionCode: words(120),
  serviceId: words(120),
  circuitId: words(120),
  accountId: words(120),
  planExpiry: logDaySchema.nullable().default(null),
  slaPercent: z
    .number({ message: "Type a number." })
    .min(1)
    .max(100, "100 at most.")
    .nullable()
    .default(null),
  monthlyCost: z.number({ message: "Type a number." }).min(0).nullable().default(null),
  /** The number a monitoring tool knows it by, checked against what it sends. */
  monitorId: words(MONITOR_ID_LENGTH),
  /** The shared webhook whose monitor that is. Null where the link only has its own. */
  sharedWebhookId: z.guid().nullable().default(null),
  details: z.partialRecord(z.enum(DETAIL_KEYS), z.string().trim().max(500)).default({}),
  /** Only what is sent is changed; null clears it. */
  credentials: ispCredentialsSchema.partial().optional(),
});
export type SaveIspLink = z.input<typeof saveIspLinkSchema>;
export type IspLinkInput = z.output<typeof saveIspLinkSchema>;

/** A tool that may report on a link. Its secret is never part of this. */
export const ispWebhookInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  setAt: z.string(),
  lastHeardAt: z.string().nullable(),
  expectMinutes: z.number().int().nullable(),
  /** It should have called by now and has not. The link may still be fine. */
  silent: z.boolean(),
});
export type IspWebhookInfo = z.infer<typeof ispWebhookInfoSchema>;
export const MOST_WEBHOOKS = 10;

export const saveIspWebhookSchema = z.object({
  name: z.string().trim().min(1, "Name the tool.").max(60),
  expectMinutes: z
    .number({ message: "Type a number." })
    .int("Whole minutes only.")
    .min(5, "5 minutes or more.")
    .max(10_080, "A week at most.")
    .nullable()
    .default(null),
});
export type SaveIspWebhook = z.input<typeof saveIspWebhookSchema>;

export const ispLinkSchema = saveIspLinkSchema.omit({ credentials: true }).extend({
  id: z.string(),
  locationName: z.string().nullable(),
  hasCredentials: z.boolean(),
  state: z.enum(ISP_STATES),
  stateSince: z.string().nullable(),
  lastSignalAt: z.string().nullable(),
  webhooks: z.array(ispWebhookInfoSchema),
});
export type IspLink = z.output<typeof ispLinkSchema>;

/** Shown once. Only a fingerprint of the secret is stored. */
export const ispWebhookSchema = z.object({
  id: z.string(),
  path: z.string(),
  secret: z.string(),
});
export type IspWebhook = z.infer<typeof ispWebhookSchema>;

/** A monitor the shared webhook spoke of that has no link to go to. */
export const ispWaitingMonitorSchema = z.object({
  monitorId: z.string(),
  name: z.string().nullable(),
  state: z.enum(["up", "down"]),
  at: z.string(),
  /** Several links have its number, so none of them can be chosen. */
  clash: z.boolean(),
});
export type IspWaitingMonitor = z.infer<typeof ispWaitingMonitorSchema>;

export const MOST_SHARED_WEBHOOKS = 20;
export const saveSharedWebhookSchema = z.object({
  name: z.string().trim().min(1, "Name the webhook.").max(60),
});
export type SaveSharedWebhook = z.infer<typeof saveSharedWebhookSchema>;

/** A webhook for many of a company's links. They share an address; the secret tells them apart. */
export const ispSharedWebhookSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  setAt: z.string(),
  lastHeardAt: z.string().nullable(),
  /** How many active links it watches. */
  links: z.number().int(),
  waiting: z.array(ispWaitingMonitorSchema),
});
export type IspSharedWebhook = z.infer<typeof ispSharedWebhookSchema>;

export const matchMonitorSchema = z.object({
  monitorId: z.string().trim().min(1).max(MONITOR_ID_LENGTH),
  linkId: z.guid({ message: "Choose a link." }),
});
export type MatchMonitor = z.infer<typeof matchMonitorSchema>;

export const recordSignalSchema = z
  .object({
    state: z.enum(["up", "down"]),
    at: z.iso.datetime({ offset: true, message: "Pick a time." }),
    /** For an outage nobody recorded: when it came back, so both are entered at once. */
    until: z.iso.datetime({ offset: true, message: "Pick a time." }).nullable().default(null),
    message: words(500),
  })
  .refine((v) => v.until === null || v.state === "down", {
    message: "Only for a link that went down.",
    path: ["until"],
  })
  .refine((v) => v.until === null || Date.parse(v.until) > Date.parse(v.at), {
    message: "It came back after it went down.",
    path: ["until"],
  });
export type RecordSignal = z.input<typeof recordSignalSchema>;

export const ispEventSchema = z.object({
  id: z.string(),
  linkId: z.string(),
  state: z.enum(ISP_STATES),
  at: z.string(),
  source: z.enum(["webhook", "manual", "system"]),
  message: z.string().nullable(),
  /** How many more times the same thing was said before it changed. */
  repeats: z.number().int(),
  recordedByName: z.string().nullable(),
  webhookName: z.string().nullable(),
});
export type IspEvent = z.infer<typeof ispEventSchema>;

export const ISP_CAUSES = [
  "short",
  "provider",
  "fibre-cut",
  "power",
  "our-equipment",
  "planned",
  "billing",
  "other",
] as const;
export type IspCause = (typeof ISP_CAUSES)[number];
export const ISP_CAUSE_LABELS: Record<IspCause, string> = {
  short: "Short drop",
  provider: "Fault at the provider",
  "fibre-cut": "Fibre or cable cut",
  power: "Power",
  "our-equipment": "Our own equipment",
  planned: "Planned work",
  billing: "Billing or plan expired",
  other: "Something else",
};

export const SR_STATUSES = ["open", "closed"] as const;
export type SrStatus = (typeof SR_STATUSES)[number];

/** Where an outage stands: still going, over and unanswered, or dealt with. */
export const OUTAGE_STATES = ["down", "open", "auto", "manual"] as const;
export type OutageState = (typeof OUTAGE_STATES)[number];
export const OUTAGE_STATE_LABELS: Record<OutageState, string> = {
  down: "Still down",
  open: "Needs attention",
  auto: "Auto",
  manual: "Manual",
};
export const outageStateOf = (o: { endedAt: unknown; resolvedHow: string | null }): OutageState =>
  o.endedAt === null ? "down" : o.resolvedHow === null ? "open" : (o.resolvedHow as OutageState);

/** What can be said about an outage's request in one word, for filtering and reading. */
export const OUTAGE_SR_STATES = ["none", "open", "closed", "not-needed"] as const;
export type OutageSrState = (typeof OUTAGE_SR_STATES)[number];
export const OUTAGE_SR_LABELS: Record<OutageSrState, string> = {
  none: "No SR",
  open: "SR open",
  closed: "SR closed",
  "not-needed": "SR not needed",
};

export const updateOutageSchema = z
  .object({
    cause: z.enum(ISP_CAUSES).nullable(),
    /** A request already raised about the same link. */
    srId: z.guid().nullable(),
    srNotNeeded: z.boolean(),
    resolution: words(2000),
    remarks: words(2000),
  })
  .refine((v) => !(v.srId && v.srNotNeeded), {
    message: "It has an SR, so one was needed.",
    path: ["srNotNeeded"],
  });
export type UpdateOutage = z.input<typeof updateOutageSchema>;

export const ispOutageSchema = z.object({
  id: z.string(),
  linkId: z.string(),
  linkName: z.string(),
  provider: z.string(),
  circuitId: z.string().nullable(),
  locationName: z.string().nullable(),
  startedAt: z.string(),
  /** Null while it is still down. */
  endedAt: z.string().nullable(),
  seconds: z.number().int(),
  state: z.enum(OUTAGE_STATES),
  resolvedAt: z.string().nullable(),
  resolvedByName: z.string().nullable(),
  cause: z.enum(ISP_CAUSES).nullable(),
  srId: z.string().nullable(),
  srNumber: z.string().nullable(),
  srState: z.enum(OUTAGE_SR_STATES),
  resolution: z.string().nullable(),
  remarks: z.string().nullable(),
});
export type IspOutage = z.infer<typeof ispOutageSchema>;

/** A length as people say it, down to the second where it is short. */
export function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole}s`;
  if (whole >= 600) return formatDurationMinutes(whole / 60);
  return whole % 60 === 0 ? `${whole / 60}m` : `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

/** "SR 100", but not "SR SR-100" where the provider's own number says it already. */
export const srName = (number: string | null): string =>
  number === null ? "SR with no number yet" : /^sr\b/i.test(number) ? number : `SR ${number}`;

const srFields = {
  number: words(120),
  contact: words(200),
  raisedAt: z.iso.datetime({ offset: true, message: "When was it raised?" }),
};
export const raiseSrSchema = z.object({
  linkId: z.guid({ message: "Choose a link." }),
  ...srFields,
  note: words(4000),
  /** The outages it is about, all of this link. */
  outageIds: z.array(z.guid()).max(100).default([]),
});
export type RaiseSr = z.input<typeof raiseSrSchema>;
export const editSrSchema = z.object(srFields);
export type EditSr = z.input<typeof editSrSchema>;

export const SR_ACTIONS = ["update", "close", "reopen"] as const;
export type SrAction = (typeof SR_ACTIONS)[number];
export const addSrUpdateSchema = z
  .object({
    action: z.enum(SR_ACTIONS),
    body: words(4000),
    contact: words(200),
    /** When closing: also resolve its outages that are over. */
    resolveOutages: z.boolean().default(false),
  })
  .refine((v) => v.action === "close" || v.body !== null, {
    message: "Say what happened.",
    path: ["body"],
  });
export type AddSrUpdate = z.input<typeof addSrUpdateSchema>;

export const SR_UPDATE_KINDS = ["raised", "update", "changed", "closed", "reopened"] as const;
export type SrUpdateKind = (typeof SR_UPDATE_KINDS)[number];
export const SR_UPDATE_LABELS: Record<SrUpdateKind, string> = {
  raised: "Raised",
  update: "Update",
  changed: "Details changed",
  closed: "Closed",
  reopened: "Reopened",
};

export const ispSrSchema = z.object({
  id: z.string(),
  linkId: z.string(),
  linkName: z.string(),
  provider: z.string(),
  circuitId: z.string().nullable(),
  locationName: z.string().nullable(),
  number: z.string().nullable(),
  status: z.enum(SR_STATUSES),
  contact: z.string().nullable(),
  raisedAt: z.string(),
  raisedByName: z.string().nullable(),
  closedAt: z.string().nullable(),
  closedByName: z.string().nullable(),
  updates: z.number().int(),
  lastUpdateAt: z.string(),
  outages: z.number().int(),
});
export type IspSr = z.infer<typeof ispSrSchema>;

export const ispSrUpdateSchema = z.object({
  id: z.string(),
  kind: z.enum(SR_UPDATE_KINDS),
  body: z.string().nullable(),
  contact: z.string().nullable(),
  at: z.string(),
  byName: z.string().nullable(),
});
export type IspSrUpdate = z.infer<typeof ispSrUpdateSchema>;
export const ispSrDetailSchema = ispSrSchema.extend({
  history: z.array(ispSrUpdateSchema),
  outageList: z.array(ispOutageSchema),
});
export type IspSrDetail = z.infer<typeof ispSrDetailSchema>;

const pointSchema = z.object({ label: z.string(), value: z.number() });
export const ispSummarySchema = z.object({
  /** Over the days finished in the span. Null where nothing was monitored. */
  uptime: z.number().nullable(),
  downMinutes: z.number().int(),
  outages: z.number().int(),
  /** Outages somebody said nothing about: no SR, and not marked as not needing one. */
  withoutSr: z.number().int(),
  daily: z.array(pointSchema),
  downByLink: z.array(pointSchema),
  downByProvider: z.array(pointSchema),
  byCause: z.array(pointSchema),
  /** Always 24, midnight first, in the company's time zone. */
  byHour: z.array(pointSchema),
});
export type IspSummary = z.infer<typeof ispSummarySchema>;

export const ispAlertsSchema = z.object({
  /** Minutes down with no SR before people are told. Null never does. */
  srAfterMinutes: z.number().int().min(5).max(1440).nullable().default(30),
  /** Days before a plan expires to say so. Null never does. */
  expiryNoticeDays: z.number().int().min(1).max(90).nullable().default(30),
  /** An outage of this long or less is a short one. */
  shortSeconds: z
    .number({ message: "Type a number." })
    .int("Whole numbers only.")
    .min(5, "5 seconds or more.")
    .max(86_400, "A day at most.")
    .default(300),
  /** Resolve a short one by itself once the link is back. */
  autoResolve: z.boolean().default(false),
  /** Say a link is down only once it has been down longer than a short one. */
  holdAlerts: z.boolean().default(false),
});
export type IspAlerts = z.infer<typeof ispAlertsSchema>;

export type ParsedSignal =
  | {
      kind: "signal";
      state: "up" | "down";
      at: Date | null;
      message: string | null;
      monitorId: string | null;
      monitorName: string | null;
    }
  | { kind: "ignored"; reason: string }
  | { kind: "invalid"; reason: string };

const UP = ["up", "online", "ok", "restored", "recovered", "resolved", "1", "true"];
/** Says the tool is running and nothing about the link. */
const ALIVE = ["alive", "heartbeat"];
const DOWN = ["down", "offline", "failed", "failure", "critical", "0", "false"];

const asText = (value: unknown): string | null =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value).trim() || null
    : null;

/** A time as tools write it: ISO, or without a zone, which is taken as UTC. */
function readTime(value: unknown): Date | null | "bad" {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "number") {
    return new Date(value < 1e12 ? value * 1000 : value);
  }
  if (typeof value !== "string") return "bad";
  const zoned = /(z|[+-]\d{2}:?\d{2})$/i.test(value.trim());
  const at = new Date(zoned ? value.trim() : `${value.trim().replace(" ", "T")}Z`);
  return Number.isNaN(at.getTime()) ? "bad" : at;
}

/**
 * Read what a monitoring tool sent.
 *
 * Two shapes: Uptime Kuma's own, and a plain `{ status, time, message }` that anything
 * able to send a request can be told to write.
 */
export function parseSignal(body: unknown): ParsedSignal {
  if (typeof body === "string") {
    try {
      return parseSignal(JSON.parse(body));
    } catch {
      return parseSignal({ status: body });
    }
  }
  if (typeof body !== "object" || body === null) {
    return { kind: "invalid", reason: 'Send JSON such as { "status": "down" }.' };
  }
  const data = body as Record<string, unknown>;

  if ("heartbeat" in data) {
    const beat = data.heartbeat as Record<string, unknown> | null;
    if (!beat) return { kind: "ignored", reason: "A test message. The webhook works." };
    if (beat.status !== 0 && beat.status !== 1) {
      return { kind: "ignored", reason: "Neither up nor down: a retry or maintenance." };
    }
    const at = readTime(beat.time);
    const monitor = data.monitor as Record<string, unknown> | null | undefined;
    return {
      kind: "signal",
      state: beat.status === 1 ? "up" : "down",
      at: at === "bad" ? null : at,
      message: asText(beat.msg)?.slice(0, 500) ?? null,
      monitorId: asText(monitor?.id) ?? asText(beat.monitorID),
      monitorName: asText(monitor?.name)?.slice(0, 200) ?? null,
    };
  }

  const word = asText(data.status ?? data.state)?.toLowerCase();
  if (!word) return { kind: "invalid", reason: 'Say "status": "up" or "status": "down".' };
  if (word === "test") return { kind: "ignored", reason: "A test message. The webhook works." };
  if (ALIVE.includes(word)) {
    return { kind: "ignored", reason: "Heard. The link's state is unchanged." };
  }
  const state = UP.includes(word) ? "up" : DOWN.includes(word) ? "down" : null;
  if (!state) return { kind: "invalid", reason: `"${word.slice(0, 40)}" is not up or down.` };
  const at = readTime(data.time ?? data.at);
  if (at === "bad")
    return { kind: "invalid", reason: "That time could not be read. Use ISO 8601." };
  return {
    kind: "signal",
    state,
    at,
    message: asText(data.message)?.slice(0, 500) ?? null,
    monitorId: asText(data.monitorId),
    monitorName: asText(data.monitorName)?.slice(0, 200) ?? null,
  };
}
