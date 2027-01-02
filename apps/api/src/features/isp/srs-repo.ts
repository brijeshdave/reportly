// Author: Brijesh Dave <https://github.com/brijeshdave>
// Service requests and what was added to each. Updates are only ever added.
import type { AuthContext, ResolvedListQuery, SrUpdateKind } from "@reportly/shared";
import {
  TransactionRollbackError,
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { db } from "@/core/db/index.js";
import { ispLinks, ispOutages, ispSrUpdates, ispSrs, locations, users } from "@/core/db/schema.js";
import { type IspFilter, atSites } from "@/features/isp/repo.js";
import { type ListConfig, buildListParts } from "@/lib/list-query.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const closer = alias(users, "isp_sr_closer");

const srColumns = {
  id: ispSrs.id,
  linkId: ispSrs.linkId,
  linkName: ispLinks.name,
  provider: ispLinks.provider,
  circuitId: ispLinks.circuitId,
  locationName: locations.name,
  number: ispSrs.number,
  status: ispSrs.status,
  contact: ispSrs.contact,
  raisedAt: ispSrs.raisedAt,
  raisedBy: ispSrs.raisedBy,
  raisedByName: users.name,
  closedAt: ispSrs.closedAt,
  closedByName: closer.name,
  updates: sql<number>`(SELECT count(*)::int FROM isp_sr_updates u WHERE u.sr_id = ${ispSrs.id})`,
  lastUpdateAt: sql<Date>`(SELECT max(u.at) FROM isp_sr_updates u
    WHERE u.sr_id = ${ispSrs.id})`.mapWith(ispSrUpdates.at),
  outages: sql<number>`(SELECT count(*)::int FROM isp_outages o WHERE o.sr_id = ${ispSrs.id})`,
};

const selectSrs = () =>
  db
    .select(srColumns)
    .from(ispSrs)
    .innerJoin(ispLinks, eq(ispLinks.id, ispSrs.linkId))
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .leftJoin(users, eq(users.id, ispSrs.raisedBy))
    .leftJoin(closer, eq(closer.id, ispSrs.closedBy));

const srList: ListConfig = {
  columns: {
    number: ispSrs.number,
    status: ispSrs.status,
    contact: ispSrs.contact,
    linkId: ispSrs.linkId,
    linkName: ispLinks.name,
    provider: ispLinks.provider,
    locationId: ispLinks.locationId,
    locationName: locations.name,
    circuitId: ispLinks.circuitId,
    raisedAt: ispSrs.raisedAt,
    raisedBy: ispSrs.raisedBy,
    closedAt: ispSrs.closedAt,
    closedBy: ispSrs.closedBy,
  },
  search: {
    search: sql`concat_ws(' ', ${ispSrs.number}, ${ispSrs.contact}, ${ispLinks.name},
      ${ispLinks.provider}, ${locations.name}, ${ispLinks.circuitId}, ${ispLinks.serviceId},
      ${ispLinks.accountId}, (SELECT string_agg(concat_ws(' ', u.body, u.contact), ' ')
        FROM isp_sr_updates u WHERE u.sr_id = ${ispSrs.id}))`,
  },
  defaultSort: ispSrs.raisedAt,
  tiebreak: ispSrs.id,
};

export async function listSrs(ctx: AuthContext, companyId: string, query: ResolvedListQuery) {
  const parts = buildListParts(srList, query);
  const where = and(eq(ispSrs.companyId, companyId), atSites(ctx), parts.where);
  const rows = await selectSrs()
    .where(where)
    .orderBy(parts.orderBy)
    .limit(parts.limit)
    .offset(parts.offset);
  const [counted] = await db
    .select({ n: count() })
    .from(ispSrs)
    .innerJoin(ispLinks, eq(ispLinks.id, ispSrs.linkId))
    .leftJoin(locations, eq(locations.id, ispLinks.locationId))
    .where(where);
  return { rows, total: counted?.n ?? 0 };
}
export type SrRow = Awaited<ReturnType<typeof listSrs>>["rows"][number];

export async function getSr(
  ctx: AuthContext,
  companyId: string,
  id: string,
): Promise<SrRow | null> {
  const [row] = await selectSrs().where(
    and(eq(ispSrs.id, id), eq(ispSrs.companyId, companyId), atSites(ctx)),
  );
  return row ?? null;
}

export async function historyOf(ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: ispSrUpdates.id,
      srId: ispSrUpdates.srId,
      kind: ispSrUpdates.kind,
      body: ispSrUpdates.body,
      contact: ispSrUpdates.contact,
      at: ispSrUpdates.at,
      byUser: ispSrUpdates.byUser,
      byName: users.name,
    })
    .from(ispSrUpdates)
    .leftJoin(users, eq(users.id, ispSrUpdates.byUser))
    .where(inArray(ispSrUpdates.srId, ids))
    .orderBy(asc(ispSrUpdates.at), asc(ispSrUpdates.createdAt));
}
export type SrUpdateRow = Awaited<ReturnType<typeof historyOf>>[number];

/** Requests raised in a span, oldest first. */
export async function srsBetween(
  ctx: AuthContext,
  companyId: string,
  from: Date,
  to: Date,
  filter: IspFilter,
) {
  return selectSrs()
    .where(
      and(
        eq(ispSrs.companyId, companyId),
        atSites(ctx, filter),
        gte(ispSrs.raisedAt, from),
        lt(ispSrs.raisedAt, to),
      ),
    )
    .orderBy(asc(ispSrs.raisedAt));
}

/** Requests that something happened to in a span, whenever they were raised. */
export async function srsTouched(
  ctx: AuthContext,
  companyId: string,
  from: Date,
  to: Date,
  filter: IspFilter,
) {
  return selectSrs()
    .where(
      and(
        eq(ispSrs.companyId, companyId),
        atSites(ctx, filter),
        inArray(
          ispSrs.id,
          db
            .select({ id: ispSrUpdates.srId })
            .from(ispSrUpdates)
            .where(and(gte(ispSrUpdates.at, from), lt(ispSrUpdates.at, to))),
        ),
      ),
    )
    .orderBy(asc(ispSrs.raisedAt));
}

/** When the outages of each request began and ended. */
export async function spansOf(ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      srId: ispOutages.srId,
      startedAt: ispOutages.startedAt,
      endedAt: ispOutages.endedAt,
      cause: ispOutages.cause,
      resolution: ispOutages.resolution,
    })
    .from(ispOutages)
    .where(inArray(ispOutages.srId, ids))
    .orderBy(desc(ispOutages.startedAt));
}

interface NewUpdate {
  kind: SrUpdateKind;
  body: string | null;
  contact: string | null;
  at?: Date;
  byUser: string;
}
const add = (tx: Tx, srId: string, update: NewUpdate) =>
  tx.insert(ispSrUpdates).values({ ...update, srId });

/** Null where one of the outages is another link's, or already has a request. */
export async function raiseSr(
  values: typeof ispSrs.$inferInsert,
  outageIds: string[],
  update: NewUpdate,
): Promise<string | null> {
  return db
    .transaction(async (tx) => {
      const [made] = await tx.insert(ispSrs).values(values).returning({ id: ispSrs.id });
      await add(tx, made!.id, update);
      if (outageIds.length > 0) {
        const taken = await tx
          .update(ispOutages)
          .set({ srId: made!.id, srNotNeeded: false, updatedAt: new Date() })
          .where(
            and(
              inArray(ispOutages.id, outageIds),
              eq(ispOutages.linkId, values.linkId),
              isNull(ispOutages.srId),
            ),
          )
          .returning({ id: ispOutages.id });
        if (taken.length !== outageIds.length) tx.rollback();
      }
      return made!.id;
    })
    .catch((err: unknown) => {
      if (err instanceof TransactionRollbackError) return null;
      throw err;
    });
}

export async function editSr(
  id: string,
  change: Pick<typeof ispSrs.$inferInsert, "number" | "contact" | "raisedAt">,
  update: NewUpdate,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(ispSrs)
      .set({ ...change, updatedAt: new Date() })
      .where(eq(ispSrs.id, id));
    await add(tx, id, update);
  });
}

export async function addUpdate(id: string, update: NewUpdate): Promise<void> {
  await db.transaction((tx) => add(tx, id, update));
}

/** False where somebody else closed or reopened it first. */
export async function setStatus(
  id: string,
  status: "open" | "closed",
  userId: string,
  update: NewUpdate,
  resolveOutages: boolean,
): Promise<boolean> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const closing = status === "closed";
    const changed = await tx
      .update(ispSrs)
      .set({
        status,
        closedAt: closing ? now : null,
        closedBy: closing ? userId : null,
        updatedAt: now,
      })
      .where(and(eq(ispSrs.id, id), eq(ispSrs.status, closing ? "open" : "closed")))
      .returning({ id: ispSrs.id });
    if (changed.length === 0) return false;
    await add(tx, id, update);
    if (closing && resolveOutages) {
      await tx
        .update(ispOutages)
        .set({ resolvedHow: "manual", resolvedAt: now, resolvedBy: userId, updatedAt: now })
        .where(
          and(
            eq(ispOutages.srId, id),
            isNotNull(ispOutages.endedAt),
            isNull(ispOutages.resolvedHow),
          ),
        );
    }
    return true;
  });
}
