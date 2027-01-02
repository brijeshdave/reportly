// Author: Brijesh Dave <https://github.com/brijeshdave>
// ISP monitoring: the links, what the monitoring tool says, and what was done about it.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import {
  type AuthContext,
  ERROR_CODES,
  type FieldErrors,
  ISP_ALERTS,
  ISP_CAUSE_LABELS,
  type IspAlerts,
  type IspCause,
  type IspCredentials,
  type IspEvent,
  type IspLink,
  type IspLinkInput,
  type IspOutage,
  type IspSharedWebhook,
  type IspSummary,
  type IspWebhook,
  MONITOR_ID_LENGTH,
  MOST_SHARED_WEBHOOKS,
  MOST_WEBHOOKS,
  type MatchMonitor,
  type ParsedSignal,
  type RecordSignal,
  type SaveIspWebhook,
  type SaveSharedWebhook,
  addDays,
  civilDay,
  daysApart,
  formatDurationMinutes,
  formatSeconds,
  ispCredentialsSchema,
  outageStateOf,
  parseSignal,
  type PaginatedResult,
  type ResolvedListQuery,
  toPaginatedResult,
  type updateOutageSchema,
} from "@reportly/shared";
import type { z } from "zod";

import { systemContext } from "@/core/daily-log.js";
import { AppError } from "@/core/errors.js";
import { logger } from "@/core/logger.js";
import { notify } from "@/core/queue/notifications.js";
import { openSecret, sealSecret } from "@/core/secret-box.js";
import { isFeatureOn } from "@/core/settings/features.js";
import { getCompanySetting, getSystemSetting, setCompanySetting } from "@/core/settings/service.js";
import { hourIn, startOfDayIn, timezoneFor, todayFor } from "@/core/timezone.js";
import * as repo from "@/features/isp/repo.js";
import { type SrRow, getSr } from "@/features/isp/srs-repo.js";
import { stretches, totalsOf } from "@/features/isp/timeline.js";

const SEAL = "isp-credentials";
const NOTHING: IspCredentials = { pppoeUser: null, pppoePassword: null, notes: null };
/** How far back a signal may say something happened. */
const OLDEST_SIGNAL_DAYS = 31;

const MONITOR_TAKEN = "Another link has this monitor ID on the same webhook.";

export const invalid = (message: string, fields?: FieldErrors) =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, undefined, fields);
const notFound = (message = "Not found") => new AppError(404, ERROR_CODES.NOT_FOUND, message);

/** The caller's company, if it watches its internet links. Off reads as not there. */
export async function requireIsp(ctx: AuthContext): Promise<string> {
  if (!ctx.companyId) throw invalid("Pick a company first (X-Company-Id)");
  if (!(await isFeatureOn("ispMonitoring", ctx.companyId))) throw notFound();
  return ctx.companyId;
}

const iso = (at: Date | null) => at?.toISOString() ?? null;

/** Whether a tool that should call regularly has stopped. */
function isSilent(hook: repo.WebhookRow, now: Date): boolean {
  if (hook.expectMinutes === null) return false;
  const since = Math.max(hook.lastHeardAt?.getTime() ?? 0, hook.expectSince.getTime());
  return now.getTime() - since > hook.expectMinutes * 60_000;
}

function toLink(
  { companyId: _, credentialsSealed, ...row }: repo.LinkRow,
  hooks: repo.WebhookRow[],
): IspLink {
  const now = new Date();
  return {
    ...row,
    hasCredentials: credentialsSealed !== null,
    stateSince: iso(row.stateSince),
    lastSignalAt: iso(row.lastSignalAt),
    webhooks: hooks
      .filter((h) => h.linkId === row.id)
      .map((h) => ({
        id: h.id,
        name: h.name,
        setAt: h.setAt.toISOString(),
        lastHeardAt: iso(h.lastHeardAt),
        expectMinutes: h.expectMinutes,
        silent: isSilent(h, now),
      })),
  } as IspLink;
}

export async function links(ctx: AuthContext, companyId: string): Promise<IspLink[]> {
  const rows = await repo.listLinks(ctx, companyId);
  const hooks = await repo.webhooksOf(rows.map((r) => r.id));
  return rows.map((row) => toLink(row, hooks));
}

export async function linkRow(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<repo.LinkRow> {
  const row = await repo.getLink(ctx, companyId, id);
  if (!row) throw notFound("Link not found");
  return row;
}

export async function link(ctx: AuthContext, companyId: string, id: string): Promise<IspLink> {
  return toLink(await linkRow(ctx, companyId, id), await repo.webhooksOf([id]));
}

/* -------------------------------- credentials ------------------------------- */

function unseal(sealed: string | null): IspCredentials {
  if (!sealed) return NOTHING;
  const text = openSecret(SEAL, sealed);
  if (text === null) {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      "The stored login details can no longer be opened, because the server's secret was changed. Type them in again.",
    );
  }
  return ispCredentialsSchema.parse(JSON.parse(text));
}

/** Seal what is there with the changes over it. Nothing left stores nothing. */
export function reseal(
  sealed: string | null,
  change: Partial<IspCredentials> | undefined,
): string | null | undefined {
  if (!change) return undefined;
  // Everything replaced needs nothing opened, which is the way out of a changed secret.
  const whole = ["pppoeUser", "pppoePassword", "notes"].every((key) => key in change);
  const next = { ...(whole ? NOTHING : unseal(sealed)), ...change };
  const clean = {
    pppoeUser: next.pppoeUser || null,
    pppoePassword: next.pppoePassword || null,
    notes: next.notes || null,
  };
  return Object.values(clean).some(Boolean) ? sealSecret(SEAL, JSON.stringify(clean)) : null;
}

export async function credentials(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<IspCredentials> {
  return unseal((await linkRow(ctx, companyId, id)).credentialsSealed);
}

/* ----------------------------------- links ---------------------------------- */

async function checkLink(
  ctx: AuthContext,
  companyId: string,
  input: IspLinkInput,
  before: repo.LinkRow | null,
): Promise<void> {
  const id = before?.id ?? null;
  const fields: FieldErrors = {};
  const same = await repo.linkNamed(companyId, input.name);
  if (same && same !== id) fields.name = "Another link has this name.";
  if (input.locationId) {
    const sites = await repo.sitesOf(ctx, companyId);
    if (!sites.some((s) => s.id === input.locationId)) fields.locationId = "Choose another site.";
  }
  const { monitorId, sharedWebhookId, status } = input;
  if (sharedWebhookId) {
    const hooks = await repo.sharedWebhooks(companyId);
    if (!hooks.some((h) => h.id === sharedWebhookId)) {
      fields.sharedWebhookId = "Choose another webhook.";
    } else if (!monitorId) {
      fields.monitorId = "Which of its monitors watches this link?";
    }
  }
  // Only where it is new, so a link that shared one before this was asked can still be saved.
  const isNew =
    monitorId !== before?.monitorId ||
    sharedWebhookId !== before?.sharedWebhookId ||
    status !== before?.status;
  if (isNew && monitorId && sharedWebhookId && status === "active") {
    const others = await repo.linksWithMonitor(sharedWebhookId, monitorId);
    if (others.some((other) => other !== id)) fields.monitorId = MONITOR_TAKEN;
  }
  if (Object.keys(fields).length > 0) throw invalid("Check the link.", fields);
}

export async function createLink(
  ctx: AuthContext,
  companyId: string,
  { credentials: secret, ...input }: IspLinkInput,
): Promise<IspLink> {
  await checkLink(ctx, companyId, input, null);
  const id = await repo.insertLink(companyId, {
    ...input,
    credentialsSealed: reseal(null, secret),
  });
  if (input.status === "active") await adopt(companyId, id, input.sharedWebhookId, input.monitorId);
  return link(ctx, companyId, id);
}

export async function updateLink(
  ctx: AuthContext,
  companyId: string,
  id: string,
  { credentials: secret, ...input }: IspLinkInput,
): Promise<IspLink> {
  const before = await linkRow(ctx, companyId, id);
  await checkLink(ctx, companyId, input, before);
  await repo.updateLink(id, {
    ...input,
    credentialsSealed: reseal(before.credentialsSealed, secret),
  });
  if (input.status === "discontinued" && before.status === "active") {
    await retire(companyId, id, ctx.userId);
  }
  if (input.status === "active") await adopt(companyId, id, input.sharedWebhookId, input.monitorId);
  return link(ctx, companyId, id);
}

/** Close the books on a link: from now on nothing is known about it, and nothing asked. */
export async function retire(companyId: string, id: string, userId: string): Promise<void> {
  await repo.deleteWebhooks(id);
  await repo.recordSignal(companyId, id, {
    state: "unknown",
    at: new Date(),
    source: "system",
    message: "Discontinued",
    recordedBy: userId,
  });
}

/* ---------------------------------- webhook --------------------------------- */

const fingerprint = (secret: string) => createHash("sha256").update(secret).digest("hex");

const newSecret = () => `isp_${randomBytes(32).toString("base64url")}`;

async function hookRow(
  ctx: AuthContext,
  companyId: string,
  linkId: string,
  id: string,
): Promise<repo.WebhookRow> {
  await linkRow(ctx, companyId, linkId);
  const row = (await repo.webhooksOf([linkId])).find((h) => h.id === id);
  if (!row) throw notFound("Webhook not found");
  return row;
}

async function checkHookName(linkId: string, name: string, id: string | null): Promise<void> {
  const others = (await repo.webhooksOf([linkId])).filter((h) => h.id !== id);
  if (others.some((h) => h.name.toLowerCase() === name.toLowerCase())) {
    const message = "This link has a webhook of that name.";
    throw invalid(message, { name: message });
  }
  if (id === null && others.length >= MOST_WEBHOOKS) {
    throw invalid(`A link can have ${MOST_WEBHOOKS} webhooks.`);
  }
}

/** Let one more tool report on a link. This is the only time its secret can be read. */
export async function createWebhook(
  ctx: AuthContext,
  companyId: string,
  linkId: string,
  input: Required<SaveIspWebhook>,
): Promise<IspWebhook> {
  const row = await linkRow(ctx, companyId, linkId);
  if (row.status !== "active") throw invalid("A discontinued link takes no signals.");
  await checkHookName(linkId, input.name, null);
  const secret = newSecret();
  const id = await repo.insertWebhook({ linkId, ...input, hash: fingerprint(secret) });
  return { id, path: `/isp/hook/${linkId}`, secret };
}

export async function updateWebhook(
  ctx: AuthContext,
  companyId: string,
  linkId: string,
  id: string,
  input: Required<SaveIspWebhook>,
): Promise<IspLink> {
  const before = await hookRow(ctx, companyId, linkId, id);
  await checkHookName(linkId, input.name, id);
  await repo.updateWebhook(id, {
    ...input,
    // A new expectation starts now, not from a call made under the old one.
    ...(input.expectMinutes !== before.expectMinutes
      ? { expectSince: new Date(), silentToldAt: null }
      : {}),
  });
  return link(ctx, companyId, linkId);
}

/** Make a new secret for one tool, ending its old one. The others are not touched. */
export async function replaceSecret(
  ctx: AuthContext,
  companyId: string,
  linkId: string,
  id: string,
): Promise<IspWebhook> {
  await hookRow(ctx, companyId, linkId, id);
  const secret = newSecret();
  const now = new Date();
  await repo.updateWebhook(id, {
    hash: fingerprint(secret),
    setAt: now,
    expectSince: now,
    silentToldAt: null,
  });
  return { id, path: `/isp/hook/${linkId}`, secret };
}

export async function revokeWebhook(
  ctx: AuthContext,
  companyId: string,
  linkId: string,
  id: string,
): Promise<void> {
  await hookRow(ctx, companyId, linkId, id);
  await repo.deleteWebhooks(linkId, id);
}

const refused = () =>
  new AppError(401, ERROR_CODES.UNAUTHENTICATED, "This webhook address or secret is not valid");

/** When a signal says it happened, or now where its clock is ahead or it does not say. */
function timeOf(signal: { at: Date | null }): Date {
  const now = new Date();
  const at = signal.at && signal.at < now ? signal.at : now;
  if (tooOld(at)) throw invalid(`That was more than ${OLDEST_SIGNAL_DAYS} days ago`);
  return at;
}

const tooOld = (at: Date) => Date.now() - at.getTime() > OLDEST_SIGNAL_DAYS * 86_400_000;

/**
 * Take a signal from a monitoring tool.
 *
 * Every way of being refused looks the same, so the answer never says whether a link
 * exists. All the secret can do is say up or down about its own link.
 */
export async function receive(
  linkId: string,
  secret: string | null,
  body: unknown,
): Promise<{ recorded: boolean; message: string }> {
  const row = await repo.linkForWebhook(linkId);
  const given = Buffer.from(fingerprint(secret ?? ""));
  // Every one is compared, and one that cannot match where there are none.
  const hooks = row ? await repo.webhooksOf([linkId]) : [];
  const nothing = Buffer.from(fingerprint(randomBytes(8).toString("hex")));
  timingSafeEqual(given, nothing);
  const hook = hooks.filter((h) => timingSafeEqual(given, Buffer.from(h.hash)))[0];
  if (
    !row ||
    !hook ||
    row.status !== "active" ||
    row.companyStatus !== "active" ||
    !(await isFeatureOn("ispMonitoring", row.companyId))
  ) {
    throw refused();
  }

  const signal = parseSignal(body);
  if (signal.kind !== "invalid") {
    await repo.updateWebhook(hook.id, { lastHeardAt: new Date(), silentToldAt: null });
  }
  if (signal.kind === "ignored") return { recorded: false, message: signal.reason };
  if (signal.kind === "invalid") throw invalid(signal.reason);
  if (row.monitorId && signal.monitorId && row.monitorId !== signal.monitorId) {
    // One notification attached to every monitor would otherwise mark this link down
    // whenever any of them went.
    throw invalid(
      `This link is monitor ${row.monitorId}, and the message is about monitor ${signal.monitorId}`,
    );
  }
  return record(row.companyId, linkId, signal, hook.name);
}

async function record(
  companyId: string,
  linkId: string,
  signal: Extract<ParsedSignal, { kind: "signal" }>,
  webhookName: string,
): Promise<{ recorded: boolean; message: string }> {
  await take(companyId, linkId, {
    state: signal.state,
    at: timeOf(signal),
    source: "webhook",
    message: signal.message,
    recordedBy: null,
    webhookName,
  });
  return { recorded: true, message: `Recorded as ${signal.state}.` };
}

/* ------------------------------ shared webhooks ------------------------------ */

/** The same for each of a company's. The secret says which one is calling. */
const sharedPath = (companyId: string) => `/isp/hook/shared/${companyId}`;

/** They speak for links at every site, so not for somebody kept to some of them. */
function requireEverySite(ctx: AuthContext): void {
  if (ctx.isSuperadmin || ctx.locationIds === "all") return;
  throw new AppError(
    403,
    ERROR_CODES.FORBIDDEN,
    "Shared webhooks cover every site, and you can only see some of them.",
  );
}

async function sharedRow(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<repo.SharedWebhookRow> {
  requireEverySite(ctx);
  const row = (await repo.sharedWebhooks(companyId)).find((h) => h.id === id);
  if (!row) throw notFound("Webhook not found");
  return row;
}

export async function sharedWebhooks(
  ctx: AuthContext,
  companyId: string,
): Promise<IspSharedWebhook[]> {
  requireEverySite(ctx);
  const hooks = await repo.sharedWebhooks(companyId);
  const waiting = await repo.waitingMonitors(hooks.map((h) => h.id));
  const active = (await repo.listLinks(ctx, companyId)).filter((l) => l.status === "active");
  return hooks.map((hook) => {
    const mine = active.filter((l) => l.sharedWebhookId === hook.id);
    return {
      id: hook.id,
      name: hook.name,
      path: sharedPath(companyId),
      setAt: hook.setAt.toISOString(),
      lastHeardAt: iso(hook.lastHeardAt),
      links: mine.length,
      waiting: waiting
        .filter((m) => m.webhookId === hook.id)
        .map((m) => ({ ...m, links: mine.filter((l) => l.monitorId === m.monitorId).length }))
        // An import can give a link its number without looking here.
        .filter((m) => m.links !== 1)
        .map(({ monitorId, name, state, at, links }) => ({
          monitorId,
          name,
          state: state as "up" | "down",
          at: at.toISOString(),
          clash: links > 1,
        })),
    };
  });
}

/** Just the names, to choose from on a link. */
export const sharedWebhookNames = async (companyId: string) =>
  (await repo.sharedWebhooks(companyId)).map(({ id, name }) => ({ id, name }));

function checkSharedName(
  hooks: repo.SharedWebhookRow[],
  name: string,
  id: string | null = null,
): void {
  if (hooks.some((h) => h.id !== id && h.name.toLowerCase() === name.toLowerCase())) {
    const message = "There is a shared webhook of that name.";
    throw invalid(message, { name: message });
  }
}

/** Add one. This is the only time its secret can be read. */
export async function createSharedWebhook(
  ctx: AuthContext,
  companyId: string,
  { name }: SaveSharedWebhook,
): Promise<IspWebhook> {
  requireEverySite(ctx);
  const hooks = await repo.sharedWebhooks(companyId);
  checkSharedName(hooks, name);
  if (hooks.length >= MOST_SHARED_WEBHOOKS) {
    throw invalid(`A company can have ${MOST_SHARED_WEBHOOKS} shared webhooks.`);
  }
  const secret = newSecret();
  const id = await repo.insertSharedWebhook(
    { companyId, name, hash: fingerprint(secret) },
    hooks.length === 0,
  );
  return { id, path: sharedPath(companyId), secret };
}

export async function renameSharedWebhook(
  ctx: AuthContext,
  companyId: string,
  id: string,
  { name }: SaveSharedWebhook,
): Promise<void> {
  await sharedRow(ctx, companyId, id);
  checkSharedName(await repo.sharedWebhooks(companyId), name, id);
  await repo.updateSharedWebhook(id, { name });
}

/** Make a new secret for one, ending its old one. */
export async function replaceSharedSecret(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<IspWebhook> {
  await sharedRow(ctx, companyId, id);
  const secret = newSecret();
  await repo.updateSharedWebhook(id, { hash: fingerprint(secret), setAt: new Date() });
  return { id, path: sharedPath(companyId), secret };
}

export async function revokeSharedWebhook(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<void> {
  await sharedRow(ctx, companyId, id);
  await repo.deleteSharedWebhook(id);
}

/** Say which link a monitor watches. What it last said is then recorded for that link. */
export async function matchMonitor(
  ctx: AuthContext,
  companyId: string,
  webhookId: string,
  { monitorId, linkId }: MatchMonitor,
): Promise<void> {
  await sharedRow(ctx, companyId, webhookId);
  const row = await linkRow(ctx, companyId, linkId);
  if (row.status !== "active") throw invalid("A discontinued link takes no signals.");
  const others = await repo.linksWithMonitor(webhookId, monitorId);
  if (others.some((id) => id !== linkId)) throw invalid(MONITOR_TAKEN);
  await repo.updateLink(linkId, { monitorId, sharedWebhookId: webhookId });
  await adopt(companyId, linkId, webhookId, monitorId);
}

/**
 * Give a link what its monitor said while no link had its number.
 *
 * The tool only calls when something changes, so a link matched during an outage would
 * otherwise not be known to be down until it was up again.
 */
async function adopt(
  companyId: string,
  linkId: string,
  webhookId: string | null,
  monitorId: string | null,
): Promise<void> {
  if (!webhookId || !monitorId) return;
  // Still shared with another link: there is no telling which one it means.
  if ((await repo.linksWithMonitor(webhookId, monitorId)).length !== 1) return;
  const said = await repo.takeWaiting(webhookId, monitorId);
  if (!said || tooOld(said.at)) return;
  const hook = (await repo.sharedWebhooks(companyId)).find((h) => h.id === webhookId);
  await take(companyId, linkId, {
    state: said.state as "up" | "down",
    at: said.at,
    source: "webhook",
    message: said.message,
    recordedBy: null,
    webhookName: hook?.name,
  });
}

/**
 * Take a signal about any of a company's links, told apart by monitor number.
 *
 * Refused the same way as `receive`. A monitor without a link is answered as a success,
 * because the same notification may well be on monitors that are not internet links.
 */
export async function receiveShared(
  companyId: string,
  secret: string | null,
  body: unknown,
): Promise<{ recorded: boolean; message: string }> {
  const given = Buffer.from(fingerprint(secret ?? ""));
  // Every one is compared, and one that cannot match where there are none.
  const hooks = await repo.sharedWebhooks(companyId);
  timingSafeEqual(given, Buffer.from(fingerprint(randomBytes(8).toString("hex"))));
  const hook = hooks.filter((h) => timingSafeEqual(given, Buffer.from(h.hash)))[0];
  if (
    !hook ||
    (await repo.companyStatus(companyId)) !== "active" ||
    !(await isFeatureOn("ispMonitoring", companyId))
  ) {
    throw refused();
  }

  const signal = parseSignal(body);
  if (signal.kind === "invalid") throw invalid(signal.reason);
  await repo.updateSharedWebhook(hook.id, { lastHeardAt: new Date() });
  if (signal.kind === "ignored") return { recorded: false, message: signal.reason };
  const { monitorId } = signal;
  if (!monitorId) throw invalid('Say which monitor this is about: "monitorId": "12".');
  if (monitorId.length > MONITOR_ID_LENGTH) throw invalid("That monitor ID is too long.");

  const matches = await repo.linksWithMonitor(hook.id, monitorId);
  if (matches.length === 1) return record(companyId, matches[0]!, signal, hook.name);
  await repo.keepWaiting({
    webhookId: hook.id,
    monitorId,
    name: signal.monitorName,
    state: signal.state,
    at: timeOf(signal),
    message: signal.message,
  });
  return {
    recorded: false,
    message: `${matches.length ? "Several links have" : "No link has"} monitor ID ${monitorId}. See Internet links, Setup.`,
  };
}

export async function recordByHand(
  ctx: AuthContext,
  companyId: string,
  id: string,
  input: Required<RecordSignal>,
): Promise<IspLink> {
  const row = await linkRow(ctx, companyId, id);
  if (row.status !== "active") throw invalid("A discontinued link takes no signals.");
  const at = new Date(input.at);
  const until = input.until ? new Date(input.until) : null;
  const now = new Date();
  if (at > now) throw invalid("Check the time.", { at: "That has not happened yet." });
  if (until && until > now) {
    throw invalid("Check the time.", { until: "That has not happened yet." });
  }
  if (now.getTime() - at.getTime() > OLDEST_SIGNAL_DAYS * 86_400_000) {
    throw invalid("Check the time.", { at: `More than ${OLDEST_SIGNAL_DAYS} days ago.` });
  }
  const said = { source: "manual" as const, message: input.message, recordedBy: ctx.userId };
  // An outage already over is a record, not news: nobody is told a link is down when it is up.
  await take(companyId, id, { ...said, state: input.state, at }, until === null);
  if (until) await take(companyId, id, { ...said, state: "up", at: until }, false);
  return link(ctx, companyId, id);
}

/** Record it, tell people if it is news, and redo any finished day it falls in. */
async function take(
  companyId: string,
  linkId: string,
  signal: repo.Signal,
  news = true,
): Promise<void> {
  const rules = await alerts(companyId);
  const result = await repo.recordSignal(
    companyId,
    linkId,
    signal,
    rules.autoResolve ? rules.shortSeconds : null,
  );
  if (!result.changed) return;
  const timeZone = await timezoneFor(companyId);
  const today = await todayFor(companyId);
  const day = civilDay(signal.at, timeZone);
  if (day < today) await summariseDays(companyId, [linkId], day, addDays(today, -1), timeZone);
  if (!result.latest || !news) return;

  if (signal.state === "down") {
    // Somebody who recorded it by hand has already decided it is worth saying.
    const left =
      rules.holdAlerts && signal.source === "webhook"
        ? signal.at.getTime() + rules.shortSeconds * 1000 - Date.now()
        : 0;
    if (left > 0) await lookAgainIn(left);
    else await tellDown(companyId, linkId, signal.recordedBy, signal.message);
  } else if (result.was?.state === "down") {
    const seconds = (signal.at.getTime() - result.was.since.getTime()) / 1000;
    // One kept quiet because it was short is not news now that it is over either.
    if (!(await repo.wasTold(linkId, signal.at)) && seconds <= rules.shortSeconds) return;
    const row = await repo.getLink(systemContext(companyId), companyId, linkId);
    if (!row) return;
    await notify({
      type: "isp.restored",
      companyId,
      actorUserId: signal.recordedBy,
      title: `${row.name} is back`,
      body: `The ${row.provider} link${placeOf(row)} was down for ${formatSeconds(seconds)}.`,
      link: "/isp/outages",
    });
  }
}

const placeOf = (row: repo.LinkRow) => (row.locationName ? ` at ${row.locationName}` : "");

/** Say a link is down, once for each outage however many ways this is reached. */
async function tellDown(
  companyId: string,
  linkId: string,
  actorUserId: string | null,
  message: string | null,
): Promise<void> {
  if (!(await repo.claimTelling(linkId))) return;
  const row = await repo.getLink(systemContext(companyId), companyId, linkId);
  if (!row) return;
  await notify({
    type: "isp.down",
    companyId,
    actorUserId,
    title: `${row.name} is down`,
    body: `The ${row.provider} link${placeOf(row)} stopped responding.${message ? ` ${message}` : ""}`,
    link: "/isp/outages",
  });
}

/**
 * Run the checks as soon as a held alert is due. Lost, it only waits for the next regular
 * look, a few minutes later.
 */
async function lookAgainIn(ms: number): Promise<void> {
  // Loaded here because that module runs this one's checks.
  const { ISP_JOB, getMaintenanceQueue } = await import("@/core/queue/maintenance.js");
  try {
    await getMaintenanceQueue().add(ISP_JOB, {}, { delay: ms + 1000, removeOnComplete: true });
  } catch (err) {
    logger.warn({ err, feature: "isp" }, "Could not time a held alert; the next check sends it");
  }
}

async function tellHeld(companyId: string, rules: IspAlerts, now: Date): Promise<void> {
  const wait = rules.holdAlerts ? rules.shortSeconds * 1000 : 0;
  for (const o of await repo.openUntold(companyId, new Date(now.getTime() - wait))) {
    const lasted = formatSeconds((now.getTime() - o.startedAt.getTime()) / 1000);
    await tellDown(companyId, o.linkId, null, `Down for ${lasted} so far.`);
  }
}

export async function events(ctx: AuthContext, companyId: string, id: string): Promise<IspEvent[]> {
  await linkRow(ctx, companyId, id);
  return (await repo.recentEvents(id, 100)).map(
    (e) => ({ ...e, at: e.at.toISOString() }) as IspEvent,
  );
}

/* ---------------------------------- outages --------------------------------- */

export const toOutage = ({
  resolvedHow,
  srNotNeeded,
  srStatus,
  srRaisedAt: _,
  ...row
}: repo.OutageRow): IspOutage =>
  ({
    ...row,
    startedAt: row.startedAt.toISOString(),
    endedAt: iso(row.endedAt),
    resolvedAt: iso(row.resolvedAt),
    seconds: Math.round(((row.endedAt ?? new Date()).getTime() - row.startedAt.getTime()) / 1000),
    state: outageStateOf({ endedAt: row.endedAt, resolvedHow }),
    srState: srNotNeeded ? "not-needed" : (srStatus ?? "none"),
  }) as IspOutage;

/** A span of days as instants: from the first midnight to the one after the last. */
async function windowOf(companyId: string, from: string, to: string) {
  const timeZone = await timezoneFor(companyId);
  return {
    timeZone,
    start: startOfDayIn(from, timeZone),
    end: startOfDayIn(addDays(to, 1), timeZone),
  };
}

function checkSpan(from: string, to: string): void {
  if (from > to) throw invalid("The first day is after the last.");
  if (daysApart(from, to) > 366) throw invalid("Choose a year or less.");
}

/** Every outage of a span, for the management pack. */
export async function outages(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.IspFilter,
): Promise<IspOutage[]> {
  checkSpan(from, to);
  const { start, end } = await windowOf(companyId, from, to);
  return (await repo.outagesBetween(ctx, companyId, start, end, filter)).map(toOutage);
}

export async function listOutages(
  ctx: AuthContext,
  companyId: string,
  query: ResolvedListQuery,
): Promise<PaginatedResult<IspOutage>> {
  const { rows, total } = await repo.listOutages(ctx, companyId, query);
  return toPaginatedResult(rows.map(toOutage), total, query);
}

export async function outage(ctx: AuthContext, companyId: string, id: string): Promise<IspOutage> {
  const row = await repo.getOutage(ctx, companyId, id);
  if (!row) throw notFound("Outage not found");
  return toOutage(row);
}

export async function srRow(ctx: AuthContext, companyId: string, id: string): Promise<SrRow> {
  const row = await getSr(ctx, companyId, id);
  if (!row) throw notFound("Service request not found");
  return row;
}

export async function updateOutage(
  ctx: AuthContext,
  companyId: string,
  id: string,
  input: z.output<typeof updateOutageSchema>,
): Promise<IspOutage> {
  const before = await outage(ctx, companyId, id);
  if (input.srId && input.srId !== before.srId) {
    const sr = await srRow(ctx, companyId, input.srId);
    if (sr.linkId !== before.linkId) {
      throw invalid("Check the SR.", { srId: "That SR is about another link." });
    }
  }
  await repo.updateOutage(id, input);
  return outage(ctx, companyId, id);
}

/** Say an outage has been dealt with, or that it has not after all. */
export async function setResolved(
  ctx: AuthContext,
  companyId: string,
  id: string,
  resolved: boolean,
): Promise<IspOutage> {
  const before = await outage(ctx, companyId, id);
  if (before.state === "down") throw invalid("The link is still down.");
  const now = new Date();
  await repo.updateOutage(
    id,
    resolved
      ? { resolvedHow: "manual", resolvedAt: now, resolvedBy: ctx.userId }
      : { resolvedHow: null, resolvedAt: null, resolvedBy: null, reopenedAt: now },
  );
  return outage(ctx, companyId, id);
}

/** How many past outages the company's limit would resolve. */
export const countShort = async (ctx: AuthContext, companyId: string) =>
  repo.countShort(ctx, companyId, (await alerts(companyId)).shortSeconds);
export const resolveShort = async (ctx: AuthContext, companyId: string) =>
  repo.resolveShort(ctx, companyId, (await alerts(companyId)).shortSeconds);

/* ------------------------------- finished days ------------------------------ */

/** Work out and store the days of a span for these links. All of it can be redone. */
export async function summariseDays(
  companyId: string,
  linkIds: string[],
  from: string,
  to: string,
  timeZone: string,
): Promise<void> {
  if (from > to || linkIds.length === 0) return;
  const points = await repo.pointsFor(
    linkIds,
    startOfDayIn(from, timeZone),
    startOfDayIn(addDays(to, 1), timeZone),
  );
  const rows: Parameters<typeof repo.saveDays>[0] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const start = startOfDayIn(day, timeZone);
    const end = startOfDayIn(addDays(day, 1), timeZone);
    for (const [linkId, list] of points) {
      const totals = totalsOf(stretches(list, start, end));
      if (totals.upSeconds + totals.downSeconds > 0) {
        rows.push({ linkId, day, companyId, ...totals });
      }
    }
  }
  for (let i = 0; i < rows.length; i += 500) await repo.saveDays(rows.slice(i, i + 500));
}

/** Sum up every day that has finished since the last time, however long ago that was. */
async function summariseFinished(companyId: string, now: Date): Promise<void> {
  const timeZone = await timezoneFor(companyId);
  const yesterday = addDays(await todayFor(companyId, now), -1);
  for (const row of await repo.summaryProgress(companyId)) {
    if (!row.firstAt) continue;
    // A discontinued link has nothing to sum up after the day it ended.
    const ended =
      row.state === "unknown" && row.stateSince ? civilDay(row.stateSince, timeZone) : yesterday;
    const from = row.lastDay ? addDays(row.lastDay, 1) : civilDay(row.firstAt, timeZone);
    await summariseDays(companyId, [row.id], from, ended < yesterday ? ended : yesterday, timeZone);
  }
}

export const alerts = async (companyId: string): Promise<IspAlerts> =>
  (await getCompanySetting(ISP_ALERTS, companyId)) ?? (await getSystemSetting(ISP_ALERTS));
export const saveAlerts = (companyId: string, input: IspAlerts): Promise<IspAlerts> =>
  setCompanySetting(ISP_ALERTS, companyId, input);

async function remindAboutSr(companyId: string, minutes: number, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - minutes * 60_000);
  for (const o of await repo.openWithoutSr(companyId, cutoff)) {
    // Marked first: told twice is worse than the rare one lost to a crash here.
    await repo.updateOutage(o.id, { srToldAt: now });
    await notify({
      type: "isp.no-sr",
      companyId,
      actorUserId: null,
      title: `${o.linkName} is still down and has no SR`,
      body: `Down for ${formatDurationMinutes((now.getTime() - o.startedAt.getTime()) / 60_000)}. Raise one with ${o.provider}, or mark it as not needed.`,
      link: "/isp/outages",
    });
  }
}

async function remindAboutExpiry(companyId: string, days: number, now: Date): Promise<void> {
  const today = await todayFor(companyId, now);
  for (const row of await repo.expiringBy(companyId, today, addDays(today, days))) {
    const left = daysApart(today, row.planExpiry!);
    await repo.markExpiryTold(row.id, row.planExpiry!);
    await notify({
      type: "isp.expiring",
      companyId,
      actorUserId: null,
      title: `${row.name} ${left === 0 ? "expires today" : `expires in ${left} ${left === 1 ? "day" : "days"}`}`,
      body: `Renew the plan with ${row.provider}.`,
      link: "/isp?tab=links",
    });
  }
}

/** A tool that stopped calling is not an outage, but the next one could go unseen. */
async function tellAboutSilence(companyId: string, now: Date): Promise<void> {
  for (const hook of await repo.silentWebhooks(companyId, now)) {
    await repo.updateWebhook(hook.id, { silentToldAt: now });
    const since = hook.lastHeardAt ?? hook.expectSince;
    const minutes = (now.getTime() - since.getTime()) / 60_000;
    await notify({
      type: "isp.silent",
      companyId,
      actorUserId: null,
      title: `${hook.name} has gone quiet about ${hook.linkName}`,
      body: `Nothing heard for ${formatDurationMinutes(minutes)}. Check that it is running. An outage it missed can be recorded by hand.`,
      link: `/isp/links/${hook.linkId}`,
    });
  }
}

/** The every-few-minutes look at what is due. Safe to run at any time, any number of times. */
export async function runIspChecks(now = new Date()): Promise<{ companies: number }> {
  let companies = 0;
  for (const companyId of await repo.companiesWithLinks()) {
    if (!(await isFeatureOn("ispMonitoring", companyId))) continue;
    companies += 1;
    try {
      const rules = await alerts(companyId);
      const { srAfterMinutes, expiryNoticeDays } = rules;
      await tellHeld(companyId, rules, now);
      await summariseFinished(companyId, now);
      await tellAboutSilence(companyId, now);
      if (srAfterMinutes !== null) await remindAboutSr(companyId, srAfterMinutes, now);
      if (expiryNoticeDays !== null) await remindAboutExpiry(companyId, expiryNoticeDays, now);
    } catch (err) {
      logger.error({ err, feature: "isp", companyId }, "ISP checks failed");
    }
  }
  return { companies };
}

/* ---------------------------------- figures --------------------------------- */

export const uptimeOf = (rows: { upSeconds: number; downSeconds: number }[]): number | null => {
  const up = rows.reduce((sum, r) => sum + r.upSeconds, 0);
  const down = rows.reduce((sum, r) => sum + r.downSeconds, 0);
  return up + down === 0 ? null : (up / (up + down)) * 100;
};

/** Group rows by a name, keeping the order they first appear in. */
export function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(keyOf(row));
    if (list) list.push(row);
    else groups.set(keyOf(row), [row]);
  }
  return [...groups];
}

export async function summary(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: repo.IspFilter,
): Promise<IspSummary> {
  checkSpan(from, to);
  const { start, end, timeZone } = await windowOf(companyId, from, to);
  const [days, list] = await Promise.all([
    repo.daysBetween(ctx, companyId, from, to, filter),
    repo.outagesBetween(ctx, companyId, start, end, filter),
  ]);
  const downBy = (keyOf: (row: repo.DayRow) => string) =>
    groupBy(days, keyOf)
      .map(([label, rows]) => ({
        label,
        value: Math.round(rows.reduce((sum, r) => sum + r.downSeconds, 0) / 60),
      }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const o of list) hours[hourIn(timeZone, o.startedAt)]! += 1;
  return {
    uptime: uptimeOf(days),
    downMinutes: Math.round(days.reduce((sum, r) => sum + r.downSeconds, 0) / 60),
    outages: list.length,
    withoutSr: list.filter((o) => !o.srId && !o.srNotNeeded && o.resolvedHow !== "auto").length,
    daily: groupBy(days, (d) => d.day).flatMap(([label, rows]) => {
      const value = uptimeOf(rows);
      return value === null ? [] : [{ label, value }];
    }),
    downByLink: downBy((d) => d.name).slice(0, 15),
    downByProvider: downBy((d) => d.provider),
    byCause: groupBy(list, (o) => o.cause ?? "")
      .map(([cause, rows]) => ({
        label: cause ? ISP_CAUSE_LABELS[cause as IspCause] : "Not said",
        value: rows.length,
      }))
      .sort((a, b) => b.value - a.value),
    byHour: hours.map((value, hour) => ({ label: String(hour).padStart(2, "0"), value })),
  };
}
