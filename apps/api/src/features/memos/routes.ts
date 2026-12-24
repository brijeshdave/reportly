// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memo API. Reading needs no permission of its own: being party to a memo is the right to
// read it, and the service decides who is.
import {
  PERMISSIONS,
  type Permission,
  acknowledgeMemoSchema,
  closeMemoSchema,
  memoDetailSchema,
  memoEvidenceQuerySchema,
  memoEvidenceSchema,
  memoPersonSchema,
  memoSchema,
  memoSettingsSchema,
  replyMemoSchema,
  saveMemoSchema,
  withdrawMemoSchema,
} from "@reportly/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import * as memos from "@/features/memos/service.js";

const tags = ["Memos"];
const idParams = z.object({ id: z.guid() });

export async function memoRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const signedIn = [app.authenticate, app.companyContext];
  const guard = (permission: Permission) => [...signedIn, app.requirePermission(permission)];
  /** That it happened, and to which memo. Never what it says, nor to whom. */
  const audit = (request: FastifyRequest, action: string, id: string) =>
    recordAudit(request, request.ctx!, { action, details: { id } });

  app.get(
    "/memos",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "The memos you may read: to you, by you, or by people under you",
        description: "Everybody's, with `memos:read-all`. The newest 500. Drafts are your own.",
        response: { 200: z.array(memoSchema) },
      },
    },
    async (request) => memos.list(request.ctx!, await memos.requireMemos(request.ctx!)),
  );

  app.post(
    "/memos",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Write a memo as a draft only you can see",
        body: saveMemoSchema,
        response: { 201: memoDetailSchema },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const memo = await memos.create(request.ctx!, companyId, request.body);
      await audit(request, "memo.create", memo.id);
      return reply.status(201).send(memo);
    },
  );

  // Fixed words before /memos/:id, so none is read as an id.
  app.get(
    "/memos/people",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Who you may write to",
        response: { 200: z.array(memoPersonSchema) },
      },
    },
    async (request) => memos.recipients(request.ctx!, await memos.requireMemos(request.ctx!)),
  );

  app.get(
    "/memos/people/:userId/evidence",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Overdue tasks, missed routines and activity of somebody you may write to",
        params: z.object({ userId: z.string() }),
        querystring: memoEvidenceQuerySchema,
        response: { 200: memoEvidenceSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { from, to } = request.query;
      return memos.preview(request.ctx!, companyId, request.params.userId, from, to);
    },
  );

  app.get(
    "/memos/settings",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "The memo types, and when an unread one is chased",
        response: { 200: memoSettingsSchema },
      },
    },
    async (request) => memos.settings(await memos.requireMemos(request.ctx!)),
  );

  app.put(
    "/memos/settings",
    {
      preHandler: guard(PERMISSIONS.MEMOS_MANAGE),
      schema: {
        tags,
        summary: "Set the memo types, and when an unread one is chased",
        body: memoSettingsSchema,
        response: { 200: memoSettingsSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const saved = await memos.saveSettings(companyId, request.body);
      await recordAudit(request, request.ctx!, { action: "memo.settings", details: saved });
      return saved;
    },
  );

  app.get(
    "/memos/:id",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "One memo. A 404 if it is not yours to read",
        params: idParams,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) =>
      memos.detail(request.ctx!, await memos.requireMemos(request.ctx!), request.params.id),
  );

  app.put(
    "/memos/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Change your draft",
        params: idParams,
        body: saveMemoSchema,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const memo = await memos.update(request.ctx!, companyId, request.params.id, request.body);
      await audit(request, "memo.update", memo.id);
      return memo;
    },
  );

  app.delete(
    "/memos/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Discard your draft. An issued memo can only be withdrawn",
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      await memos.discard(request.ctx!, companyId, request.params.id);
      await audit(request, "memo.discard", request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/memos/:id/issue",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Issue your draft. Its words and evidence are fixed from here",
        params: idParams,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const memo = await memos.issue(request.ctx!, companyId, request.params.id);
      await audit(request, "memo.issue", memo.id);
      return memo;
    },
  );

  app.post(
    "/memos/:id/acknowledge",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "Say you have read a memo to you, with a reply if you like",
        params: idParams,
        body: acknowledgeMemoSchema,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const memo = await memos.acknowledge(request.ctx!, companyId, id, request.body.reply);
      await audit(request, "memo.acknowledge", id);
      return memo;
    },
  );

  app.post(
    "/memos/:id/reply",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "Reply, once, to a memo you have acknowledged",
        params: idParams,
        body: replyMemoSchema,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const memo = await memos.reply(request.ctx!, companyId, id, request.body.reply);
      await audit(request, "memo.reply", id);
      return memo;
    },
  );

  app.post(
    "/memos/:id/close",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "Close an acknowledged memo you issued",
        params: idParams,
        body: closeMemoSchema,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const memo = await memos.close(request.ctx!, companyId, id, request.body.note);
      await audit(request, "memo.close", id);
      return memo;
    },
  );

  app.post(
    "/memos/:id/withdraw",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "Withdraw a memo you issued, saying why. It stays on record",
        params: idParams,
        body: withdrawMemoSchema,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const memo = await memos.withdraw(request.ctx!, companyId, id, request.body.reason);
      await audit(request, "memo.withdraw", id);
      return memo;
    },
  );
}
