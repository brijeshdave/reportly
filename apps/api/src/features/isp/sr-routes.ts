// Author: Brijesh Dave <https://github.com/brijeshdave>
// Service requests over HTTP. There is no delete: a request raised by mistake is closed.
import {
  PERMISSIONS,
  type Permission,
  addSrUpdateSchema,
  editSrSchema,
  ispSrDetailSchema,
  ispSrSchema,
  listQuerySchema,
  paginatedResult,
  raiseSrSchema,
} from "@reportly/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import { requireIsp } from "@/features/isp/service.js";
import * as srs from "@/features/isp/srs.js";
import { resolveListQuery } from "@/lib/resolve-list-query.js";

const tags = ["ISP monitoring"];
const idParams = z.object({ id: z.guid() });

export async function ispSrRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = (permission: Permission) => [
    app.authenticate,
    app.companyContext,
    app.requirePermission(permission),
  ];

  app.get(
    "/isp/requests",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "Service requests raised with providers",
        querystring: listQuerySchema,
        response: { 200: paginatedResult(ispSrSchema) },
      },
    },
    async (request) =>
      srs.listSrs(
        request.ctx!,
        await requireIsp(request.ctx!),
        await resolveListQuery(request.query, request.authUserId),
      ),
  );

  app.post(
    "/isp/requests",
    {
      preHandler: guard(PERMISSIONS.ISP_LOG),
      schema: {
        tags,
        summary: "Record a service request raised about a link and its outages",
        body: raiseSrSchema,
        response: { 201: ispSrDetailSchema },
      },
    },
    async (request, reply) => {
      const made = await srs.raiseSr(request.ctx!, await requireIsp(request.ctx!), request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.sr.raise",
        details: { id: made.id, linkId: made.linkId, number: made.number },
      });
      return reply.status(201).send(made);
    },
  );

  app.get(
    "/isp/requests/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "One service request, with its history and outages",
        params: idParams,
        response: { 200: ispSrDetailSchema },
      },
    },
    async (request) => srs.sr(request.ctx!, await requireIsp(request.ctx!), request.params.id),
  );

  app.put(
    "/isp/requests/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_LOG),
      schema: {
        tags,
        summary: "Correct a service request's number, contact or time",
        description: "What changed is added to its history.",
        params: idParams,
        body: editSrSchema,
        response: { 200: ispSrDetailSchema },
      },
    },
    async (request) => {
      const { id } = request.params;
      const saved = await srs.editSr(
        request.ctx!,
        await requireIsp(request.ctx!),
        id,
        request.body,
      );
      await recordAudit(request, request.ctx!, {
        action: "isp.sr.edit",
        details: { id, ...request.body },
      });
      return saved;
    },
  );

  app.post(
    "/isp/requests/:id/updates",
    {
      preHandler: guard(PERMISSIONS.ISP_LOG),
      schema: {
        tags,
        summary: "Add an update to a service request, close it, or reopen it",
        description: "Closing or reopening one that already is answers 409.",
        params: idParams,
        body: addSrUpdateSchema,
        response: { 200: ispSrDetailSchema },
      },
    },
    async (request) => {
      const { id } = request.params;
      const saved = await srs.addUpdate(
        request.ctx!,
        await requireIsp(request.ctx!),
        id,
        request.body,
      );
      await recordAudit(request, request.ctx!, {
        action: `isp.sr.${request.body.action}`,
        details: { id },
      });
      return saved;
    },
  );
}
