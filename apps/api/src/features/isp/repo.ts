// Author: Brijesh Dave <https://github.com/brijeshdave>
// ISP monitoring data access: links, signals, outages and the finished days.
import type { AuthContext, IspDetailKey, IspState, ResolvedListQuery } from "@reportly/shared";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { type PgUpdateSetSource, alias } from "drizzle-orm/pg-core";

import { db } from "@/core/db/index.js";
import {
  companies,
  ispDaily,
  ispEvents,
  ispLinks,
  ispOutages,
  ispSharedWebhooks,
  ispSrs,
  ispWaitingMonitors,
  ispWebhooks,
  locations,
  users,
} from "@/core/db/schema.js";
import { withLocationsNullable } from "@/core/db/scoped.js";
import { type ListConfig, buildListParts } from "@/lib/list-query.js";
import { type StatePoint, outageSpans } from "@/features/isp/timeline.js";

const linkColumns = {
  id: ispLinks.id,
  companyId: ispLinks.companyId,
  locationId: ispLinks.locationId,
  locationName: locations.name,
  name: ispLinks.name,
  status: ispLinks.status,
  provider: ispLinks.provider,
  linkType: ispLinks.linkType,
  priority: ispLinks.priority,
  bandwidthMbps: ispLinks.bandwidthMbps,
  connectionCode: ispLinks.connectionCode,
  serviceId: ispLinks.serviceId,
  circuitId: ispLinks.circuitId,
  accountId: ispLinks.accountId,
  planExpiry: ispLinks.planExpiry,
  slaPercent: ispLinks.slaPercent,
  monthlyCost: ispLinks.monthlyCost,
  monitorId: ispLinks.monitorId,
  sharedWebhookId: ispLinks.sharedWebhookId,
  details: ispLinks.details,
  credentialsSealed: ispLinks.credentialsSealed,
  state: ispLinks.state,
  stateSince: ispLinks.stateSince,
  lastSignalAt: ispLinks.lastSignalAt,
};

export interface IspFilter {
  locationId?: string[];
  linkId?: string[];
}

export const atSites = (ctx: AuthContext, filter: IspFilter = {}) =>
  and(
    withLocationsNullable(ctx, ispLinks.locationId),
    filter.locationId?.length ? inArray(ispLinks.locationId, filter.locationId) : undefined,
    filter.linkId?.length ? inArray(ispLinks.id, filter.linkId) : undefined,
  );

/** The links at the sites the caller may see. */
export async function listLinks(ctx: AuthContext, companyId: string, filter: IspFilter = {}) {
  return db
    .select(linkColumns)
    .from(ispLinks)
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .where(and(eq(ispLinks.companyId, companyId), atSites(ctx, filter)))
    .orderBy(asc(ispLinks.status), asc(locations.name), asc(ispLinks.name));
}
export type LinkRow = Awaited<ReturnType<typeof listLinks>>[number];

export async function getLink(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<LinkRow | null> {
  const [row] = await db
    .select(linkColumns)
    .from(ispLinks)
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .where(and(eq(ispLinks.id, id), eq(ispLinks.companyId, companyId), atSites(ctx)));
  return row ?? null;
}

/** For the webhook, which has a link and a secret and nobody signed in. */
export async function linkForWebhook(id: string) {
  const [row] = await db
    .select({
      id: ispLinks.id,
      companyId: ispLinks.companyId,
      status: ispLinks.status,
      monitorId: ispLinks.monitorId,
      companyStatus: companies.status,
    })
    .from(ispLinks)
    .innerJoin(companies, eq(companies.id, ispLinks.companyId))
    .where(eq(ispLinks.id, id));
  return row ?? null;
}

export interface LinkValues {
  locationId: string | null;
  name: string;
  status: string;
  provider: string;
  linkType: string | null;
  priority: string | null;
  bandwidthMbps: number | null;
  connectionCode: string | null;
  serviceId: string | null;
  circuitId: string | null;
  accountId: string | null;
  planExpiry: string | null;
  slaPercent: number | null;
  monthlyCost: number | null;
  monitorId: string | null;
  sharedWebhookId: string | null;
  details: Partial<Record<IspDetailKey, string>>;
  /** Left out, the stored one stays. */
  credentialsSealed?: string | null;
}

/** The id of a link with this name in the company, whatever its case. */
export async function linkNamed(companyId: string, name: string): Promise<string | null> {
  const [row] = await db
    .select({ id: ispLinks.id })
    .from(ispLinks)
    .where(and(eq(ispLinks.companyId, companyId), sql`lower(${ispLinks.name}) = lower(${name})`));
  return row?.id ?? null;
}

export async function insertLink(companyId: string, values: LinkValues): Promise<string> {
  const [row] = await db
    .insert(ispLinks)
    .values({ ...values, companyId })
    .returning({ id: ispLinks.id });
  return row!.id;
}

export async function updateLink(id: string, values: Partial<LinkValues>): Promise<void> {
  await db
    .update(ispLinks)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(ispLinks.id, id));
}

/** Write a whole spreadsheet or none of it. */
export async function saveLinks(
  companyId: string,
  rows: { id: string | null; values: LinkValues }[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const { id, values } of rows) {
      if (id) {
        await tx
          .update(ispLinks)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(ispLinks.id, id));
      } else {
        await tx.insert(ispLinks).values({ ...values, companyId });
      }
    }
  });
}

/* --------------------------------- webhooks --------------------------------- */

export type WebhookRow = typeof ispWebhooks.$inferSelect;

export async function webhooksOf(linkIds: string[]): Promise<WebhookRow[]> {
  if (linkIds.length === 0) return [];
  return db
    .select()
    .from(ispWebhooks)
    .where(inArray(ispWebhooks.linkId, linkIds))
    .orderBy(asc(ispWebhooks.createdAt));
}

export async function insertWebhook(
  values: Pick<WebhookRow, "linkId" | "name" | "hash" | "expectMinutes">,
): Promise<string> {
  const [row] = await db.insert(ispWebhooks).values(values).returning({ id: ispWebhooks.id });
  return row!.id;
}

export async function updateWebhook(id: string, values: Partial<WebhookRow>): Promise<void> {
  await db
    .update(ispWebhooks)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(ispWebhooks.id, id));
}

export async function deleteWebhooks(linkId: string, id?: string): Promise<void> {
  await db
    .delete(ispWebhooks)
    .where(and(eq(ispWebhooks.linkId, linkId), id ? eq(ispWebhooks.id, id) : undefined));
}

/* ------------------------------ shared webhooks ------------------------------ */

export type SharedWebhookRow = typeof ispSharedWebhooks.$inferSelect;

export async function sharedWebhooks(companyId: string): Promise<SharedWebhookRow[]> {
  return db
    .select()
    .from(ispSharedWebhooks)
    .where(eq(ispSharedWebhooks.companyId, companyId))
    .orderBy(asc(ispSharedWebhooks.createdAt));
}

export async function companyStatus(companyId: string): Promise<string | null> {
  const [row] = await db
    .select({ status: companies.status })
    .from(companies)
    .where(eq(companies.id, companyId));
  return row?.status ?? null;
}

/**
 * Add one. The company's first takes on the links that already have a monitor number, as
 * there is no other tool those numbers could belong to.
 */
export async function insertSharedWebhook(
  values: Pick<SharedWebhookRow, "companyId" | "name" | "hash">,
  first: boolean,
): Promise<string> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(ispSharedWebhooks)
      .values(values)
      .returning({ id: ispSharedWebhooks.id });
    if (first) {
      await tx
        .update(ispLinks)
        .set({ sharedWebhookId: row!.id })
        .where(and(eq(ispLinks.companyId, values.companyId), isNotNull(ispLinks.monitorId)));
    }
    return row!.id;
  });
}

export async function updateSharedWebhook(
  id: string,
  values: Partial<SharedWebhookRow>,
): Promise<void> {
  await db
    .update(ispSharedWebhooks)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(ispSharedWebhooks.id, id));
}

/** Its waiting monitors go with it. Its links stay, watched by nothing. */
export async function deleteSharedWebhook(id: string): Promise<void> {
  await db.delete(ispSharedWebhooks).where(eq(ispSharedWebhooks.id, id));
}

/** The active links with a monitor. One, unless numbers were typed twice before that was refused. */
export async function linksWithMonitor(webhookId: string, monitorId: string): Promise<string[]> {
  const rows = await db
    .select({ id: ispLinks.id })
    .from(ispLinks)
    .where(
      and(
        eq(ispLinks.sharedWebhookId, webhookId),
        eq(ispLinks.status, "active"),
        eq(ispLinks.monitorId, monitorId),
      ),
    );
  return rows.map((r) => r.id);
}

export type WaitingRow = typeof ispWaitingMonitors.$inferSelect;
/** More than this and something is wrong at the sender. The rest are not kept. */
const MOST_WAITING = 200;

/** Keep the newest thing a monitor without a link said. */
export async function keepWaiting(
  values: Pick<WaitingRow, "webhookId" | "monitorId" | "name" | "state" | "at" | "message">,
): Promise<void> {
  const { webhookId, monitorId, ...said } = values;
  const others = await db.$count(
    ispWaitingMonitors,
    and(eq(ispWaitingMonitors.webhookId, webhookId), ne(ispWaitingMonitors.monitorId, monitorId)),
  );
  if (others >= MOST_WAITING) return;
  await db
    .insert(ispWaitingMonitors)
    .values(values)
    .onConflictDoUpdate({
      target: [ispWaitingMonitors.webhookId, ispWaitingMonitors.monitorId],
      set: { ...said, updatedAt: new Date() },
      setWhere: lte(ispWaitingMonitors.at, values.at),
    });
}

export async function waitingMonitors(webhookIds: string[]): Promise<WaitingRow[]> {
  if (webhookIds.length === 0) return [];
  return db
    .select()
    .from(ispWaitingMonitors)
    .where(inArray(ispWaitingMonitors.webhookId, webhookIds))
    .orderBy(asc(ispWaitingMonitors.name), asc(ispWaitingMonitors.monitorId));
}

/** Remove a waiting monitor and say what it last said, so only one caller acts on it. */
export async function takeWaiting(
  webhookId: string,
  monitorId: string,
): Promise<WaitingRow | null> {
  const [row] = await db
    .delete(ispWaitingMonitors)
    .where(
      and(eq(ispWaitingMonitors.webhookId, webhookId), eq(ispWaitingMonitors.monitorId, monitorId)),
    )
    .returning();
  return row ?? null;
}

/** Webhooks that should have called by now, that nobody has been told about. */
export async function silentWebhooks(companyId: string, now: Date) {
  return db
    .select({
      id: ispWebhooks.id,
      name: ispWebhooks.name,
      linkId: ispLinks.id,
      linkName: ispLinks.name,
      lastHeardAt: ispWebhooks.lastHeardAt,
      expectSince: ispWebhooks.expectSince,
    })
    .from(ispWebhooks)
    .innerJoin(ispLinks, eq(ispLinks.id, ispWebhooks.linkId))
    .where(
      and(
        eq(ispLinks.companyId, companyId),
        eq(ispLinks.status, "active"),
        isNull(ispWebhooks.silentToldAt),
        sql`greatest(${ispWebhooks.lastHeardAt}, ${ispWebhooks.expectSince})
          + make_interval(mins => ${ispWebhooks.expectMinutes}) < ${now.toISOString()}::timestamptz`,
      ),
    );
}

export async function sitesOf(ctx: AuthContext, companyId: string) {
  return db
    .select({ id: locations.id, name: locations.name })
    .from(locations)
    .where(and(eq(locations.companyId, companyId), withLocationsNullable(ctx, locations.id)));
}

export interface Signal {
  state: IspState;
  at: Date;
  source: "webhook" | "manual" | "system";
  message: string | null;
  recordedBy: string | null;
  webhookName?: string;
}

export interface Recorded {
  /** Whether this altered the history, rather than repeating what was known. */
  changed: boolean;
  /** Whether it is the newest thing known, so what it says is true now. */
  latest: boolean;
  /** The state it replaced, and since when. */
  was: { state: IspState; since: Date } | null;
}

/**
 * Put one signal into a link's history.
 *
 * The link's row is locked first, so two signals arriving together are taken in turn
 * and cannot both open an outage. A late one is put where it belongs, and the outages
 * around it are moved to fit.
 */
export async function recordSignal(
  companyId: string,
  linkId: string,
  signal: Signal,
  /** Resolve an outage by itself if it was no longer than this. */
  shortSeconds: number | null = null,
): Promise<Recorded> {
  return db.transaction(async (tx) => {
    await tx
      .select({ id: ispLinks.id })
      .from(ispLinks)
      .where(eq(ispLinks.id, linkId))
      .for("update");
    await tx
      .update(ispLinks)
      .set({
        lastSignalAt: sql`greatest(${ispLinks.lastSignalAt}, ${signal.at.toISOString()}::timestamptz)`,
      })
      .where(eq(ispLinks.id, linkId));

    const newest = [desc(ispEvents.at), desc(ispEvents.createdAt)] as const;
    const [before] = await tx
      .select()
      .from(ispEvents)
      .where(and(eq(ispEvents.linkId, linkId), lte(ispEvents.at, signal.at)))
      .orderBy(...newest)
      .limit(1);
    if (before?.state === signal.state) {
      await tx
        .update(ispEvents)
        .set({ repeats: before.repeats + 1, updatedAt: new Date() })
        .where(eq(ispEvents.id, before.id));
      return { changed: false, latest: false, was: null };
    }
    await tx.insert(ispEvents).values({ ...signal, companyId, linkId });

    const [top] = await tx
      .select()
      .from(ispEvents)
      .where(eq(ispEvents.linkId, linkId))
      .orderBy(...newest)
      .limit(1);
    const latest = top!.at.getTime() <= signal.at.getTime();
    if (latest) {
      await tx
        .update(ispLinks)
        .set({ state: signal.state, stateSince: signal.at })
        .where(eq(ispLinks.id, linkId));
    }

    // Everything since it was last known not to be down. No outage can reach back
    // past that point, so nothing before it can have changed.
    const [clear] = await tx
      .select({ at: ispEvents.at })
      .from(ispEvents)
      .where(
        and(eq(ispEvents.linkId, linkId), lt(ispEvents.at, signal.at), ne(ispEvents.state, "down")),
      )
      .orderBy(desc(ispEvents.at))
      .limit(1);
    const points = await tx
      .select({ state: ispEvents.state, at: ispEvents.at })
      .from(ispEvents)
      .where(and(eq(ispEvents.linkId, linkId), clear ? gte(ispEvents.at, clear.at) : undefined))
      .orderBy(asc(ispEvents.at), asc(ispEvents.createdAt));
    const known = await tx
      .select({
        id: ispOutages.id,
        startedAt: ispOutages.startedAt,
        endedAt: ispOutages.endedAt,
      })
      .from(ispOutages)
      .where(
        and(
          eq(ispOutages.linkId, linkId),
          clear ? or(isNull(ispOutages.endedAt), gt(ispOutages.endedAt, clear.at)) : undefined,
        ),
      )
      .orderBy(asc(ispOutages.startedAt));

    // Matched by overlap, so what was written about an outage stays with it when its
    // start or end turns out to be different.
    const free = [...known];
    const touched: string[] = [];
    for (const span of outageSpans(points as StatePoint[])) {
      const match = free.findIndex(
        (o) =>
          (span.endedAt === null || o.startedAt <= span.endedAt) &&
          (o.endedAt === null || o.endedAt >= span.startedAt),
      );
      if (match === -1) {
        const [made] = await tx
          .insert(ispOutages)
          .values({ ...span, companyId, linkId })
          .returning({ id: ispOutages.id });
        touched.push(made!.id);
      } else {
        const [outage] = free.splice(match, 1);
        const same = (a: Date | null, b: Date | null) => a?.getTime() === b?.getTime();
        if (same(outage!.startedAt, span.startedAt) && same(outage!.endedAt, span.endedAt)) {
          continue;
        }
        touched.push(outage!.id);
        await tx
          .update(ispOutages)
          .set({ ...span, updatedAt: new Date() })
          .where(eq(ispOutages.id, outage!.id));
      }
    }
    await settle(tx, touched, shortSeconds);
    return {
      changed: true,
      latest,
      was: before ? { state: before.state as IspState, since: before.at } : null,
    };
  });
}

/** Each link's signals across a window, with the last one before it. */
export async function pointsFor(
  linkIds: string[],
  from: Date,
  to: Date,
): Promise<Map<string, StatePoint[]>> {
  const result = new Map<string, StatePoint[]>(linkIds.map((id) => [id, []]));
  if (linkIds.length === 0) return result;
  const columns = { linkId: ispEvents.linkId, state: ispEvents.state, at: ispEvents.at };
  const opening = await db
    .selectDistinctOn([ispEvents.linkId], columns)
    .from(ispEvents)
    .where(and(inArray(ispEvents.linkId, linkIds), lt(ispEvents.at, from)))
    .orderBy(ispEvents.linkId, desc(ispEvents.at), desc(ispEvents.createdAt));
  const inside = await db
    .select(columns)
    .from(ispEvents)
    .where(and(inArray(ispEvents.linkId, linkIds), gte(ispEvents.at, from), lt(ispEvents.at, to)))
    .orderBy(asc(ispEvents.at), asc(ispEvents.createdAt));
  for (const row of [...opening, ...inside]) {
    result.get(row.linkId)!.push({ state: row.state as IspState, at: row.at });
  }
  return result;
}

export async function recentEvents(linkId: string, limit: number) {
  return db
    .select({
      id: ispEvents.id,
      linkId: ispEvents.linkId,
      state: ispEvents.state,
      at: ispEvents.at,
      source: ispEvents.source,
      message: ispEvents.message,
      repeats: ispEvents.repeats,
      webhookName: ispEvents.webhookName,
      recordedByName: users.name,
    })
    .from(ispEvents)
    .leftJoin(users, eq(users.id, ispEvents.recordedBy))
    .where(eq(ispEvents.linkId, linkId))
    .orderBy(desc(ispEvents.at), desc(ispEvents.createdAt))
    .limit(limit);
}

/** How long it has lasted, in seconds. */
export const outageSeconds = sql<number>`extract(epoch FROM
  coalesce(${ispOutages.endedAt}, now()) - ${ispOutages.startedAt})::int`;

/** Nobody has written, attached or decided anything about it. */
const untouched = and(
  isNull(ispOutages.srId),
  eq(ispOutages.srNotNeeded, false),
  isNull(ispOutages.cause),
  isNull(ispOutages.resolution),
  isNull(ispOutages.remarks),
  isNull(ispOutages.reopenedAt),
  sql`NOT EXISTS (SELECT 1 FROM attachments a
    WHERE a.owner_type = 'isp-outage' AND a.owner_id = ${ispOutages.id})`,
);
const shortOne = (seconds: number) =>
  and(
    isNotNull(ispOutages.endedAt),
    isNull(ispOutages.resolvedHow),
    sql`${ispOutages.endedAt} - ${ispOutages.startedAt} <= make_interval(secs => ${seconds})`,
    untouched,
  );
const BY_ITSELF = "The link came back by itself.";
const AS_AUTO = {
  resolvedHow: "auto",
  resolvedAt: sql`${ispOutages.endedAt}`,
  resolvedBy: null,
  cause: "short",
  resolution: BY_ITSELF,
  srNotNeeded: true,
};
/** Not dealt with after all. What was filled in by itself goes; what somebody wrote stays. */
const wasAuto = sql`${ispOutages.resolvedHow} IS NOT DISTINCT FROM 'auto'`;
export const AS_OPEN = {
  resolvedHow: null,
  resolvedAt: null,
  resolvedBy: null,
  cause: sql`CASE WHEN ${wasAuto} THEN nullif(${ispOutages.cause}, 'short')
    ELSE ${ispOutages.cause} END`,
  resolution: sql`CASE WHEN ${wasAuto} THEN nullif(${ispOutages.resolution}, ${BY_ITSELF})
    ELSE ${ispOutages.resolution} END`,
  srNotNeeded: sql`${ispOutages.srNotNeeded} AND NOT (${wasAuto})`,
};

/**
 * Resolve the short ones by themselves, and take that back where a later signal shows an
 * outage was longer, or is not over.
 */
async function settle(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  ids: string[],
  shortSeconds: number | null,
): Promise<void> {
  if (ids.length === 0) return;
  const these = inArray(ispOutages.id, ids);
  await tx
    .update(ispOutages)
    .set(AS_OPEN)
    .where(
      and(
        these,
        isNotNull(ispOutages.resolvedHow),
        or(
          isNull(ispOutages.endedAt),
          shortSeconds === null
            ? undefined
            : and(
                eq(ispOutages.resolvedHow, "auto"),
                sql`${ispOutages.endedAt} - ${ispOutages.startedAt} > make_interval(secs => ${shortSeconds})`,
              ),
        ),
      ),
    );
  if (shortSeconds !== null) {
    await tx
      .update(ispOutages)
      .set(AS_AUTO)
      .where(and(these, shortOne(shortSeconds)));
  }
}

const shortOnes = (ctx: AuthContext, companyId: string, seconds: number) =>
  and(
    eq(ispOutages.companyId, companyId),
    inArray(
      ispOutages.linkId,
      db
        .select({ id: ispLinks.id })
        .from(ispLinks)
        .where(and(eq(ispLinks.companyId, companyId), atSites(ctx))),
    ),
    shortOne(seconds),
  );

/** Past outages the limit would resolve, at the sites the caller may see. */
export const countShort = (ctx: AuthContext, companyId: string, seconds: number) =>
  db.$count(ispOutages, shortOnes(ctx, companyId, seconds));

export async function resolveShort(
  ctx: AuthContext,
  companyId: string,
  seconds: number,
): Promise<number> {
  const rows = await db
    .update(ispOutages)
    .set(AS_AUTO)
    .where(shortOnes(ctx, companyId, seconds))
    .returning({ id: ispOutages.id });
  return rows.length;
}

const resolver = alias(users, "isp_outage_resolver");

const outageColumns = {
  id: ispOutages.id,
  linkId: ispOutages.linkId,
  linkName: ispLinks.name,
  provider: ispLinks.provider,
  circuitId: ispLinks.circuitId,
  locationName: locations.name,
  startedAt: ispOutages.startedAt,
  endedAt: ispOutages.endedAt,
  resolvedHow: ispOutages.resolvedHow,
  resolvedAt: ispOutages.resolvedAt,
  resolvedByName: resolver.name,
  cause: ispOutages.cause,
  srId: ispOutages.srId,
  srNotNeeded: ispOutages.srNotNeeded,
  srNumber: ispSrs.number,
  srStatus: ispSrs.status,
  srRaisedAt: ispSrs.raisedAt,
  resolution: ispOutages.resolution,
  remarks: ispOutages.remarks,
};

const selectOutages = () =>
  db
    .select(outageColumns)
    .from(ispOutages)
    .innerJoin(ispLinks, eq(ispLinks.id, ispOutages.linkId))
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .leftJoin(ispSrs, eq(ispSrs.id, ispOutages.srId))
    .leftJoin(resolver, eq(resolver.id, ispOutages.resolvedBy));

/** Outages that began in a window, newest first. */
export async function outagesBetween(
  ctx: AuthContext,
  companyId: string,
  from: Date,
  to: Date,
  filter: IspFilter = {},
) {
  return selectOutages()
    .where(
      and(
        eq(ispOutages.companyId, companyId),
        atSites(ctx, filter),
        gte(ispOutages.startedAt, from),
        lt(ispOutages.startedAt, to),
      ),
    )
    .orderBy(desc(ispOutages.startedAt));
}
export type OutageRow = Awaited<ReturnType<typeof outagesBetween>>[number];

const outageState = sql`CASE WHEN ${ispOutages.endedAt} IS NULL THEN 'down'
  ELSE coalesce(${ispOutages.resolvedHow}, 'open') END`;
const outageSrState = sql`CASE WHEN ${ispOutages.srNotNeeded} THEN 'not-needed'
  ELSE coalesce(${ispSrs.status}, 'none') END`;

const outageList: ListConfig = {
  columns: {
    startedAt: ispOutages.startedAt,
    endedAt: ispOutages.endedAt,
    linkId: ispOutages.linkId,
    linkName: ispLinks.name,
    provider: ispLinks.provider,
    locationId: ispLinks.locationId,
    locationName: locations.name,
    circuitId: ispLinks.circuitId,
    cause: ispOutages.cause,
    srId: ispOutages.srId,
    srNumber: ispSrs.number,
    resolvedBy: ispOutages.resolvedBy,
    resolvedAt: ispOutages.resolvedAt,
  },
  computed: { state: outageState, srState: outageSrState, seconds: outageSeconds },
  search: {
    search: sql`concat_ws(' ', ${ispLinks.name}, ${ispLinks.provider}, ${locations.name},
      ${ispLinks.circuitId}, ${ispLinks.serviceId}, ${ispLinks.accountId}, ${ispSrs.number},
      ${ispOutages.remarks}, ${ispOutages.resolution})`,
  },
  defaultSort: ispOutages.startedAt,
  tiebreak: ispOutages.id,
};

export async function listOutages(ctx: AuthContext, companyId: string, query: ResolvedListQuery) {
  const parts = buildListParts(outageList, query);
  const where = and(eq(ispOutages.companyId, companyId), atSites(ctx), parts.where);
  const rows = await selectOutages()
    .where(where)
    .orderBy(parts.orderBy)
    .limit(parts.limit)
    .offset(parts.offset);
  const [counted] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(ispOutages)
    .innerJoin(ispLinks, eq(ispLinks.id, ispOutages.linkId))
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .leftJoin(ispSrs, eq(ispSrs.id, ispOutages.srId))
    .where(where);
  return { rows, total: counted?.count ?? 0 };
}

export async function getOutage(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<OutageRow | null> {
  const [row] = await selectOutages().where(
    and(eq(ispOutages.id, id), eq(ispOutages.companyId, companyId), atSites(ctx)),
  );
  return row ?? null;
}

export async function outagesOfSr(srId: string): Promise<OutageRow[]> {
  return selectOutages().where(eq(ispOutages.srId, srId)).orderBy(desc(ispOutages.startedAt));
}

export async function updateOutage(
  id: string,
  change: PgUpdateSetSource<typeof ispOutages>,
): Promise<void> {
  await db
    .update(ispOutages)
    .set({ ...change, updatedAt: new Date() })
    .where(eq(ispOutages.id, id));
}

/** Outages still open since before `cutoff` that nobody has said anything about an SR for. */
export async function openWithoutSr(companyId: string, cutoff: Date) {
  return selectOutages().where(
    and(
      eq(ispOutages.companyId, companyId),
      isNull(ispOutages.endedAt),
      isNull(ispOutages.srId),
      eq(ispOutages.srNotNeeded, false),
      isNull(ispOutages.srToldAt),
      lte(ispOutages.startedAt, cutoff),
    ),
  );
}

/** Outages still going since before `cutoff` that people have not been told of. */
export async function openUntold(companyId: string, cutoff: Date) {
  return db
    .select({ linkId: ispOutages.linkId, startedAt: ispOutages.startedAt })
    .from(ispOutages)
    .where(
      and(
        eq(ispOutages.companyId, companyId),
        isNull(ispOutages.endedAt),
        isNull(ispOutages.downToldAt),
        lte(ispOutages.startedAt, cutoff),
      ),
    );
}

/** Mark a link's present outage as told. False where it is over, or somebody else told it. */
export async function claimTelling(linkId: string): Promise<boolean> {
  const rows = await db
    .update(ispOutages)
    .set({ downToldAt: new Date() })
    .where(
      and(eq(ispOutages.linkId, linkId), isNull(ispOutages.endedAt), isNull(ispOutages.downToldAt)),
    )
    .returning({ id: ispOutages.id });
  return rows.length > 0;
}

/** Whether people were told of the outage that ended at this moment. */
export async function wasTold(linkId: string, endedAt: Date): Promise<boolean> {
  const [row] = await db
    .select({ at: ispOutages.downToldAt })
    .from(ispOutages)
    .where(and(eq(ispOutages.linkId, linkId), eq(ispOutages.endedAt, endedAt)));
  return row?.at != null;
}

/** Active links whose plan ends by `day`, once for each expiry date. */
export async function expiringBy(companyId: string, from: string, day: string) {
  return db
    .select({
      id: ispLinks.id,
      name: ispLinks.name,
      provider: ispLinks.provider,
      planExpiry: ispLinks.planExpiry,
    })
    .from(ispLinks)
    .where(
      and(
        eq(ispLinks.companyId, companyId),
        eq(ispLinks.status, "active"),
        gte(ispLinks.planExpiry, from),
        lte(ispLinks.planExpiry, day),
        sql`${ispLinks.expiryToldFor} IS DISTINCT FROM ${ispLinks.planExpiry}`,
      ),
    );
}

export async function markExpiryTold(id: string, day: string): Promise<void> {
  await db.update(ispLinks).set({ expiryToldFor: day }).where(eq(ispLinks.id, id));
}

/** Every company with a link, for the scheduled work. */
export async function companiesWithLinks(): Promise<string[]> {
  return (await db.selectDistinct({ id: ispLinks.companyId }).from(ispLinks)).map((r) => r.id);
}

/** Each link's first signal and the last day already summarised. */
// `isp_links.id` is written out: a query over one table names its columns bare, and a
// bare `id` inside these subqueries would be the event's own.
export async function summaryProgress(companyId: string) {
  return db
    .select({
      id: ispLinks.id,
      state: ispLinks.state,
      stateSince: ispLinks.stateSince,
      firstAt:
        sql<Date | null>`(SELECT min(e.at) FROM isp_events e WHERE e.link_id = isp_links.id)`.mapWith(
          ispEvents.at,
        ),
      lastDay: sql<
        string | null
      >`(SELECT max(d.day)::text FROM isp_daily d WHERE d.link_id = isp_links.id)`,
    })
    .from(ispLinks)
    .where(and(eq(ispLinks.companyId, companyId), isNotNull(ispLinks.lastSignalAt)));
}

export async function saveDays(rows: (typeof ispDaily.$inferInsert)[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(ispDaily)
    .values(rows)
    .onConflictDoUpdate({
      target: [ispDaily.linkId, ispDaily.day],
      set: {
        upSeconds: sql`excluded.up_seconds`,
        downSeconds: sql`excluded.down_seconds`,
        unknownSeconds: sql`excluded.unknown_seconds`,
        outages: sql`excluded.outages`,
        longestSeconds: sql`excluded.longest_seconds`,
        updatedAt: new Date(),
      },
    });
}

/** The finished days of a span, with the link each belongs to. */
export async function daysBetween(
  ctx: AuthContext,
  companyId: string,
  from: string,
  to: string,
  filter: IspFilter = {},
) {
  return db
    .select({
      linkId: ispDaily.linkId,
      day: ispDaily.day,
      upSeconds: ispDaily.upSeconds,
      downSeconds: ispDaily.downSeconds,
      unknownSeconds: ispDaily.unknownSeconds,
      outages: ispDaily.outages,
      longestSeconds: ispDaily.longestSeconds,
      name: ispLinks.name,
      provider: ispLinks.provider,
      slaPercent: ispLinks.slaPercent,
      locationName: locations.name,
    })
    .from(ispDaily)
    .innerJoin(ispLinks, eq(ispLinks.id, ispDaily.linkId))
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .where(
      and(
        eq(ispDaily.companyId, companyId),
        atSites(ctx, filter),
        gte(ispDaily.day, from),
        lte(ispDaily.day, to),
      ),
    )
    .orderBy(asc(ispDaily.day), asc(ispLinks.name));
}
export type DayRow = Awaited<ReturnType<typeof daysBetween>>[number];
