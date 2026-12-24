// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memo API. Reading needs no permission of its own: being party to a memo is the right to
// read it, and the service decides who is.
import {
  PERMISSIONS,
  type Permission,
  acknowledgeMemoSchema,
  closeMemoSchema,
  issuedBatchSchema,
  memoDetailSchema,
  memoEvidenceQuerySchema,
  memoEvidenceSchema,
  memoFiguresSchema,
  memoNoteSchema,
  memoPersonRecordSchema,
  memoPersonSchema,
  memoSchema,
  memoSettingsSchema,
  memoSummaryQuerySchema,
  memoSummarySchema,
  memoTemplateSchema,
  replyMemoSchema,
  saveMemoNotesSchema,
  saveMemoSchema,
  saveMemoTemplateSchema,
  saveMemosSchema,
  updateMemoNoteSchema,
  withdrawMemoSchema,
} from "@reportly/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import * as people from "@/features/memos/people-service.js";
import * as memos from "@/features/memos/service.js";
import * as templates from "@/features/memos/template-service.js";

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
    "/memos/people/figures",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Notes, late work and recent memos of everybody you may write to",
        description: "Those over the company's limit in the last 30 days come first.",
        response: { 200: z.array(memoFiguresSchema) },
      },
    },
    async (request) => people.people(request.ctx!, await memos.requireMemos(request.ctx!)),
  );

  app.get(
    "/memos/people/:userId/record",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "One person's notes and memos, as far as you may read them",
        params: z.object({ userId: z.string() }),
        response: { 200: memoPersonRecordSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      return people.record(request.ctx!, companyId, request.params.userId);
    },
  );

  app.get(
    "/memos/summary",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Notes and memos counted by person, by subject and by month",
        querystring: memoSummaryQuerySchema,
        response: { 200: memoSummarySchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      return people.summary(request.ctx!, companyId, request.query.from, request.query.to);
    },
  );

  app.get(
    "/memos/notes",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Notes you may read that no issued memo has used",
        response: { 200: z.array(memoNoteSchema) },
      },
    },
    async (request) => people.openNotes(request.ctx!, await memos.requireMemos(request.ctx!)),
  );

  app.post(
    "/memos/notes",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Note something about one or more people",
        description: "They are not told, and cannot see it until a memo uses it.",
        body: saveMemoNotesSchema,
        response: { 201: z.object({ added: z.number().int() }) },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const ids = await people.addNotes(request.ctx!, companyId, request.body);
      for (const id of ids) await audit(request, "memo-note.create", id);
      return reply.status(201).send({ added: ids.length });
    },
  );

  app.put(
    "/memos/notes/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Change your note, until a memo has used it",
        params: idParams,
        body: updateMemoNoteSchema,
        response: { 200: memoNoteSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const note = await people.updateNote(request.ctx!, companyId, id, request.body);
      await audit(request, "memo-note.update", id);
      return note;
    },
  );

  app.delete(
    "/memos/notes/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Delete your note, until a memo has used it",
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      await people.deleteNote(request.ctx!, companyId, request.params.id);
      await audit(request, "memo-note.delete", request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/memos/templates",
    {
      preHandler: signedIn,
      schema: {
        tags,
        summary: "The memo templates, ready-made and your company's own",
        description: "Needs `memos:issue` or `memos:templates`; only the latter sees those off.",
        response: { 200: z.array(memoTemplateSchema) },
      },
    },
    async (request) =>
      templates.readTemplates(request.ctx!, await memos.requireMemos(request.ctx!)),
  );

  app.post(
    "/memos/templates",
    {
      preHandler: guard(PERMISSIONS.MEMOS_TEMPLATES),
      schema: {
        tags,
        summary: "Add a template, or your company's version of a ready-made one",
        body: saveMemoTemplateSchema,
        response: { 201: memoTemplateSchema },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const saved = await templates.createTemplate(companyId, request.body);
      await audit(request, "memo-template.create", saved.id!);
      return reply.status(201).send(saved);
    },
  );

  app.put(
    "/memos/templates/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_TEMPLATES),
      schema: {
        tags,
        summary: "Change a template. Memos already written keep their words",
        params: idParams,
        body: saveMemoTemplateSchema,
        response: { 200: memoTemplateSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const saved = await templates.updateTemplate(companyId, id, request.body);
      await audit(request, "memo-template.update", id);
      return saved;
    },
  );

  app.delete(
    "/memos/templates/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_TEMPLATES),
      schema: {
        tags,
        summary: "Delete a template. A ready-made one goes back to how it came",
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      await templates.deleteTemplate(companyId, request.params.id);
      await audit(request, "memo-template.delete", request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/memos/batches",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Write the same memo to several people, a separate draft for each",
        body: saveMemosSchema,
        response: { 201: z.object({ batchId: z.string(), memos: z.number().int() }) },
      },
    },
    async (request, reply) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { batchId, ids } = await memos.createSeveral(request.ctx!, companyId, request.body);
      for (const id of ids) await audit(request, "memo.create", id);
      return reply.status(201).send({ batchId, memos: ids.length });
    },
  );

  app.get(
    "/memos/batches/:id",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "The memos you wrote together",
        params: idParams,
        response: { 200: z.array(memoDetailSchema) },
      },
    },
    async (request) =>
      memos.batch(request.ctx!, await memos.requireMemos(request.ctx!), request.params.id),
  );

  app.post(
    "/memos/batches/:id/issue",
    {
      preHandler: guard(PERMISSIONS.MEMOS_ISSUE),
      schema: {
        tags,
        summary: "Issue every draft of a batch, saying which could not be",
        params: idParams,
        response: { 200: issuedBatchSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { ids, ...result } = await memos.issueBatch(request.ctx!, companyId, request.params.id);
      for (const id of ids) await audit(request, "memo.issue", id);
      return result;
    },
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
        summary: "Close a memo you issued, saying whether things improved",
        params: idParams,
        body: closeMemoSchema,
        response: { 200: memoDetailSchema },
      },
    },
    async (request) => {
      const companyId = await memos.requireMemos(request.ctx!);
      const { id } = request.params;
      const memo = await memos.close(request.ctx!, companyId, id, request.body);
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
