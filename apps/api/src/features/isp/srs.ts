// Author: Brijesh Dave <https://github.com/brijeshdave>
// Service requests: raised once, then updated, closed and reopened by whoever is on it.
import {
  type AuthContext,
  ERROR_CODES,
  type IspSr,
  type IspSrDetail,
  type PaginatedResult,
  type ResolvedListQuery,
  type addSrUpdateSchema,
  type editSrSchema,
  type raiseSrSchema,
  srName,
  toPaginatedResult,
} from "@reportly/shared";
import type { z } from "zod";

import { AppError } from "@/core/errors.js";
import { notify } from "@/core/queue/notifications.js";
import { outagesOfSr } from "@/features/isp/repo.js";
import { invalid, linkRow, srRow, toOutage } from "@/features/isp/service.js";
import * as repo from "@/features/isp/srs-repo.js";
import { isUniqueViolation } from "@/lib/db-errors.js";

const conflict = (message: string) => new AppError(409, ERROR_CODES.CONFLICT, message);

const toSr = ({ raisedBy: _, ...row }: repo.SrRow): IspSr =>
  ({
    ...row,
    raisedAt: row.raisedAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    lastUpdateAt: row.lastUpdateAt.toISOString(),
  }) as IspSr;

export async function listSrs(
  ctx: AuthContext,
  companyId: string,
  query: ResolvedListQuery,
): Promise<PaginatedResult<IspSr>> {
  const { rows, total } = await repo.listSrs(ctx, companyId, query);
  return toPaginatedResult(rows.map(toSr), total, query);
}

export async function sr(ctx: AuthContext, companyId: string, id: string): Promise<IspSrDetail> {
  const row = await srRow(ctx, companyId, id);
  const [history, outages] = await Promise.all([repo.historyOf([id]), outagesOfSr(id)]);
  return {
    ...toSr(row),
    history: history.map(({ srId: _, byUser: __, at, ...u }) => ({
      ...u,
      at: at.toISOString(),
    })) as IspSrDetail["history"],
    outageList: outages.map(toOutage),
  };
}

function raisedTime(text: string): Date {
  const at = new Date(text);
  if (at.getTime() > Date.now() + 60_000) {
    throw invalid("Check the time.", { raisedAt: "That has not happened yet." });
  }
  return at;
}

const numberTaken = (err: unknown) =>
  isUniqueViolation(err)
    ? invalid("Check the SR number.", { number: "This link already has an SR with this number." })
    : err;

export async function raiseSr(
  ctx: AuthContext,
  companyId: string,
  input: z.output<typeof raiseSrSchema>,
): Promise<IspSrDetail> {
  await linkRow(ctx, companyId, input.linkId);
  const raisedAt = raisedTime(input.raisedAt);
  const { number, contact, linkId } = input;
  const id = await repo
    .raiseSr(
      { companyId, linkId, number, contact, raisedAt, raisedBy: ctx.userId },
      [...new Set(input.outageIds)],
      { kind: "raised", body: input.note, contact, at: raisedAt, byUser: ctx.userId },
    )
    .catch((err: unknown) => {
      throw numberTaken(err);
    });
  if (!id) throw conflict("One of these outages already has an SR. Reload and look again.");
  return sr(ctx, companyId, id);
}

export async function editSr(
  ctx: AuthContext,
  companyId: string,
  id: string,
  input: z.output<typeof editSrSchema>,
): Promise<IspSrDetail> {
  const before = await srRow(ctx, companyId, id);
  const raisedAt = raisedTime(input.raisedAt);
  const from = (label: string, was: string | null, now: string | null) =>
    was === now ? [] : [`${label}: ${was ?? "none"} → ${now ?? "none"}`];
  const changes = [
    ...from("SR number", before.number, input.number),
    ...from("Contact", before.contact, input.contact),
    // The reader's own time zone is not known here, so the old time is not spelled out.
    ...(before.raisedAt.getTime() === raisedAt.getTime() ? [] : ["Time raised corrected"]),
  ];
  if (changes.length > 0) {
    await repo
      .editSr(
        id,
        { number: input.number, contact: input.contact, raisedAt },
        { kind: "changed", body: changes.join("\n"), contact: null, byUser: ctx.userId },
      )
      .catch((err: unknown) => {
        throw numberTaken(err);
      });
  }
  return sr(ctx, companyId, id);
}

const DONE = { update: "updated", close: "closed", reopen: "reopened" } as const;

export async function addUpdate(
  ctx: AuthContext,
  companyId: string,
  id: string,
  { action, body, contact, resolveOutages }: z.output<typeof addSrUpdateSchema>,
): Promise<IspSrDetail> {
  await srRow(ctx, companyId, id);
  const update = { body, contact, byUser: ctx.userId };
  if (action === "update") {
    await repo.addUpdate(id, { ...update, kind: "update" });
  } else {
    const closing = action === "close";
    const done = await repo.setStatus(
      id,
      closing ? "closed" : "open",
      ctx.userId,
      { ...update, kind: closing ? "closed" : "reopened" },
      resolveOutages,
    );
    if (!done) throw conflict(`This SR is already ${closing ? "closed" : "open"}.`);
  }
  const after = await sr(ctx, companyId, id);
  const people = await repo.historyOf([id]);
  await notify({
    type: "isp.sr",
    companyId,
    actorUserId: ctx.userId,
    userIds: [...new Set(people.flatMap((u) => (u.byUser ? [u.byUser] : [])))],
    title: `${after.number ? srName(after.number) : "The SR"} for ${after.linkName} was ${DONE[action]}`,
    body: body ?? undefined,
    link: `/isp/requests/${id}`,
  });
  return after;
}
