// Author: Brijesh Dave <https://github.com/brijeshdave>
// ISP monitoring API, and the one address a monitoring tool may call.
import {
  PERMISSIONS,
  type Permission,
  ispAlertsSchema,
  ispCredentialsSchema,
  ispEventSchema,
  ispLinkSchema,
  ispOutageSchema,
  ispSharedWebhookSchema,
  ispSummarySchema,
  ispWebhookSchema,
  listQuerySchema,
  logDaySchema,
  matchMonitorSchema,
  paginatedResult,
  recordSignalSchema,
  saveIspLinkSchema,
  saveIspWebhookSchema,
  saveSharedWebhookSchema,
  updateOutageSchema,
} from "@reportly/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import { parseUpload, sendXlsx } from "@/core/spreadsheet/http.js";
import { getCompany } from "@/features/companies/service.js";
import { buildTemplate, parseCsv, parseXlsx } from "@/features/isp/import-parse.js";
import { importLinks } from "@/features/isp/import.js";
import * as isp from "@/features/isp/service.js";
import { assertNotRestoring } from "@/core/maintenance-mode.js";
import { consumeRateLimit } from "@/lib/rate-limit.js";
import { resolveListQuery } from "@/lib/resolve-list-query.js";

const tags = ["ISP monitoring"];
const idParams = z.object({ id: z.guid() });
const hookParams = z.object({ id: z.guid(), webhookId: z.guid() });
const spanQuery = z.object({
  from: logDaySchema,
  to: logDaySchema,
  locationId: z.guid().optional(),
});

/**
 * The secret, from a header only.
 *
 * Never from the address: that is written to the access log of every server between
 * the tool and here.
 */
function secretOf(request: FastifyRequest): string | null {
  const own = request.headers["x-webhook-secret"];
  if (typeof own === "string") return own.trim();
  return /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? "")?.[1] ?? null;
}

export async function ispRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = (permission: Permission) => [
    app.authenticate,
    app.companyContext,
    app.requirePermission(permission),
  ];

  app.post(
    "/isp/hook/:id",
    {
      bodyLimit: 64 * 1024,
      schema: {
        tags,
        summary: "Say a link is up or down (called by a monitoring tool)",
        description:
          "No sign-in. Send the webhook's secret as `Authorization: Bearer …` or " +
          "`X-Webhook-Secret`. The body is Uptime Kuma's own, or " +
          '`{ "status": "up" | "down", "time"?: ISO 8601, "message"?: string }`. ' +
          "Saying the same thing again is safe. A `status` of `alive` only says that the tool " +
          "is running.",
        params: idParams,
        response: { 200: z.object({ recorded: z.boolean(), message: z.string() }) },
      },
    },
    async (request) => {
      // Taken during maintenance, but there is nowhere to write one during a restore.
      await assertNotRestoring();
      await consumeRateLimit(`isp-hook:ip:${request.ip}`, 300, 60);
      await consumeRateLimit(`isp-hook:link:${request.params.id}`, 60, 60);
      return isp.receive(request.params.id, secretOf(request), request.body);
    },
  );

  app.post(
    "/isp/hook/shared/:id",
    {
      bodyLimit: 64 * 1024,
      schema: {
        tags,
        summary: "Say any of a company's links is up or down (called by a monitoring tool)",
        description:
          "As `/isp/hook/{id}`, with the company's id and a shared webhook's secret. The link is the one " +
          "with the message's monitor ID: Uptime Kuma sends it, and a plain body adds " +
          '`"monitorId": "12"`. One that no link has is kept to be matched, and answered with ' +
          "`recorded: false`.",
        params: idParams,
        response: { 200: z.object({ recorded: z.boolean(), message: z.string() }) },
      },
    },
    async (request) => {
      await assertNotRestoring();
      await consumeRateLimit(`isp-hook:ip:${request.ip}`, 300, 60);
      await consumeRateLimit(`isp-hook:company:${request.params.id}`, 300, 60);
      return isp.receiveShared(request.params.id, secretOf(request), request.body);
    },
  );

  app.get(
    "/isp/webhooks",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "The shared webhooks, and the monitors each spoke of that no link has",
        response: { 200: z.array(ispSharedWebhookSchema) },
      },
    },
    async (request) => isp.sharedWebhooks(request.ctx!, await isp.requireIsp(request.ctx!)),
  );

  app.get(
    "/isp/webhooks/names",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "The shared webhooks by name, to choose one for a link",
        response: { 200: z.array(z.object({ id: z.string(), name: z.string() })) },
      },
    },
    async (request) => isp.sharedWebhookNames(await isp.requireIsp(request.ctx!)),
  );

  app.post(
    "/isp/webhooks",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Add a shared webhook. Its secret is shown once",
        body: saveSharedWebhookSchema,
        response: { 201: ispWebhookSchema },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const made = await isp.createSharedWebhook(request.ctx!, companyId, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.shared-webhook.create",
        details: { id: made.id, ...request.body },
      });
      reply.header("cache-control", "no-store");
      return reply.status(201).send(made);
    },
  );

  app.put(
    "/isp/webhooks/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Rename a shared webhook",
        params: idParams,
        body: saveSharedWebhookSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id } = request.params;
      await isp.renameSharedWebhook(request.ctx!, companyId, id, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.shared-webhook.update",
        details: { id, ...request.body },
      });
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/isp/webhooks/:id/secret",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Make a new secret for a shared webhook, ending its old one. Shown once",
        params: idParams,
        response: { 201: ispWebhookSchema },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const made = await isp.replaceSharedSecret(request.ctx!, companyId, request.params.id);
      await recordAudit(request, request.ctx!, {
        action: "isp.shared-webhook.secret",
        details: request.params,
      });
      reply.header("cache-control", "no-store");
      return reply.status(201).send(made);
    },
  );

  app.delete(
    "/isp/webhooks/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Revoke a shared webhook. The others, and the links' own, go on working",
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      await isp.revokeSharedWebhook(request.ctx!, companyId, request.params.id);
      await recordAudit(request, request.ctx!, {
        action: "isp.shared-webhook.revoke",
        details: request.params,
      });
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/isp/webhooks/:id/monitors",
    {
      // It changes the link, so it needs what changing a link needs.
      preHandler: [
        ...guard(PERMISSIONS.ISP_WEBHOOKS),
        app.requirePermission(PERMISSIONS.ISP_MANAGE),
      ],
      schema: {
        tags,
        summary: "Say which link a monitor watches, and record what it last said",
        params: idParams,
        body: matchMonitorSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id } = request.params;
      await isp.matchMonitor(request.ctx!, companyId, id, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.monitor.match",
        details: { id, ...request.body },
      });
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/isp/links",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "The company's internet links and whether each is up",
        response: { 200: z.array(ispLinkSchema) },
      },
    },
    async (request) => isp.links(request.ctx!, await isp.requireIsp(request.ctx!)),
  );

  app.post(
    "/isp/links",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "Add an internet link",
        body: saveIspLinkSchema,
        response: { 201: ispLinkSchema },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const link = await isp.createLink(request.ctx!, companyId, request.body);
      const { credentials: _, ...after } = request.body;
      await recordAudit(request, request.ctx!, {
        action: "isp.link.create",
        details: { id: link.id, ...after },
      });
      return reply.status(201).send(link);
    },
  );

  // Before /isp/links/:id, so the word is not read as an id.
  app.get(
    "/isp/links/import/template",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: { tags, summary: "Download the link import template (.xlsx)" },
    },
    async (_request, reply) => sendXlsx(reply, await buildTemplate(), "isp-links-template.xlsx"),
  );

  app.post(
    "/isp/links/import",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "Add or update links from an .xlsx or .csv",
        description:
          "Matched on Title. A blank cell leaves what is stored. Rows whose Company is not " +
          "the one you are working in are skipped and counted. Any wrong row, and nothing " +
          "is written.",
        response: {
          200: z.object({
            created: z.number().int(),
            updated: z.number().int(),
            skipped: z.number().int(),
            problems: z.array(z.object({ line: z.number().int(), message: z.string() })),
          }),
        },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const parsed = await parseUpload(request, parseCsv, parseXlsx);
      const company = await getCompany(companyId);
      const result = await importLinks(request.ctx!, companyId, company.name, parsed);
      if (result.created + result.updated > 0) {
        await recordAudit(request, request.ctx!, {
          action: "isp.link.import",
          details: { created: result.created, updated: result.updated, skipped: result.skipped },
        });
      }
      return result;
    },
  );

  app.put(
    "/isp/links/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "Change an internet link",
        description:
          "Login details change only where they are sent. Discontinuing a link ends its " +
          "webhook and stops it being counted; its history stays.",
        params: idParams,
        body: saveIspLinkSchema,
        response: { 200: ispLinkSchema },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id } = request.params;
      const link = await isp.updateLink(request.ctx!, companyId, id, request.body);
      const { credentials, ...after } = request.body;
      await recordAudit(request, request.ctx!, {
        action: "isp.link.update",
        // Which login details changed, never what to.
        details: { id, ...after, credentialsChanged: Object.keys(credentials ?? {}) },
      });
      return link;
    },
  );

  app.get(
    "/isp/links/:id/credentials",
    {
      preHandler: guard(PERMISSIONS.ISP_SECRETS),
      schema: {
        tags,
        summary: "A link's login details and notes. Every look is recorded",
        params: idParams,
        response: { 200: ispCredentialsSchema },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const found = await isp.credentials(request.ctx!, companyId, request.params.id);
      await recordAudit(request, request.ctx!, {
        action: "isp.credentials.view",
        details: request.params,
      });
      reply.header("cache-control", "no-store");
      return found;
    },
  );

  app.post(
    "/isp/links/:id/webhooks",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Let a tool report on a link. Its secret is shown once",
        params: idParams,
        body: saveIspWebhookSchema,
        response: { 201: ispWebhookSchema },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id } = request.params;
      const made = await isp.createWebhook(request.ctx!, companyId, id, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.webhook.create",
        details: { id, webhookId: made.id, ...request.body },
      });
      reply.header("cache-control", "no-store");
      return reply.status(201).send(made);
    },
  );

  app.put(
    "/isp/links/:id/webhooks/:webhookId",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Rename a webhook, or change how often it should call",
        params: hookParams,
        body: saveIspWebhookSchema,
        response: { 200: ispLinkSchema },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id, webhookId } = request.params;
      const link = await isp.updateWebhook(request.ctx!, companyId, id, webhookId, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.webhook.update",
        details: { id, webhookId, ...request.body },
      });
      return link;
    },
  );

  app.post(
    "/isp/links/:id/webhooks/:webhookId/secret",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Make a new secret for one webhook, ending its old one. Shown once",
        params: hookParams,
        response: { 201: ispWebhookSchema },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id, webhookId } = request.params;
      const made = await isp.replaceSecret(request.ctx!, companyId, id, webhookId);
      await recordAudit(request, request.ctx!, {
        action: "isp.webhook.secret",
        details: request.params,
      });
      reply.header("cache-control", "no-store");
      return reply.status(201).send(made);
    },
  );

  app.delete(
    "/isp/links/:id/webhooks/:webhookId",
    {
      preHandler: guard(PERMISSIONS.ISP_WEBHOOKS),
      schema: {
        tags,
        summary: "Revoke one webhook. The link's others go on working",
        params: hookParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id, webhookId } = request.params;
      await isp.revokeWebhook(request.ctx!, companyId, id, webhookId);
      await recordAudit(request, request.ctx!, {
        action: "isp.webhook.revoke",
        details: request.params,
      });
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/isp/links/:id/events",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "The last 100 changes of a link's state, newest first",
        params: idParams,
        response: { 200: z.array(ispEventSchema) },
      },
    },
    async (request) =>
      isp.events(request.ctx!, await isp.requireIsp(request.ctx!), request.params.id),
  );

  app.post(
    "/isp/links/:id/events",
    {
      preHandler: guard(PERMISSIONS.ISP_LOG),
      schema: {
        tags,
        summary: "Record by hand that a link went down or came back, or a whole outage",
        params: idParams,
        body: recordSignalSchema,
        response: { 200: ispLinkSchema },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id } = request.params;
      const link = await isp.recordByHand(request.ctx!, companyId, id, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.event.record",
        details: { id, ...request.body },
      });
      return link;
    },
  );

  app.get(
    "/isp/outages",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "Outages, filtered and sorted",
        querystring: listQuerySchema,
        response: { 200: paginatedResult(ispOutageSchema) },
      },
    },
    async (request) =>
      isp.listOutages(
        request.ctx!,
        await isp.requireIsp(request.ctx!),
        await resolveListQuery(request.query, request.authUserId),
      ),
  );

  app.get(
    "/isp/outages/short",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "How many past outages are short enough to be resolved by themselves",
        response: { 200: z.object({ count: z.number().int() }) },
      },
    },
    async (request) => ({
      count: await isp.countShort(request.ctx!, await isp.requireIsp(request.ctx!)),
    }),
  );

  app.post(
    "/isp/outages/short",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "Resolve the past outages that are short",
        description: "Leaves any with an SR, a cause, notes or files, and any reopened.",
        response: { 200: z.object({ count: z.number().int() }) },
      },
    },
    async (request) => {
      const resolved = await isp.resolveShort(request.ctx!, await isp.requireIsp(request.ctx!));
      await recordAudit(request, request.ctx!, {
        action: "isp.outage.resolve-short",
        details: { count: resolved },
      });
      return { count: resolved };
    },
  );

  app.put(
    "/isp/outages/:id/resolved",
    {
      preHandler: guard(PERMISSIONS.ISP_LOG),
      schema: {
        tags,
        summary: "Resolve an outage that is over, or reopen it",
        params: idParams,
        body: z.object({ resolved: z.boolean() }),
        response: { 200: ispOutageSchema },
      },
    },
    async (request) => {
      const { id } = request.params;
      const { resolved } = request.body;
      const saved = await isp.setResolved(
        request.ctx!,
        await isp.requireIsp(request.ctx!),
        id,
        resolved,
      );
      await recordAudit(request, request.ctx!, {
        action: resolved ? "isp.outage.resolve" : "isp.outage.reopen",
        details: { id },
      });
      return saved;
    },
  );

  app.get(
    "/isp/outages/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "One outage",
        params: idParams,
        response: { 200: ispOutageSchema },
      },
    },
    async (request) =>
      isp.outage(request.ctx!, await isp.requireIsp(request.ctx!), request.params.id),
  );

  app.put(
    "/isp/outages/:id",
    {
      preHandler: guard(PERMISSIONS.ISP_LOG),
      schema: {
        tags,
        summary: "Say what caused an outage and what was done about it",
        params: idParams,
        body: updateOutageSchema,
        response: { 200: ispOutageSchema },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { id } = request.params;
      const saved = await isp.updateOutage(request.ctx!, companyId, id, request.body);
      await recordAudit(request, request.ctx!, {
        action: "isp.outage.update",
        details: { id, ...request.body },
      });
      return saved;
    },
  );

  app.get(
    "/isp/summary",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "Uptime and outages over a span, for the graphs",
        description: "Uptime covers the days that have finished, so today is not in it.",
        querystring: spanQuery,
        response: { 200: ispSummarySchema },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const { from, to, locationId } = request.query;
      return isp.summary(request.ctx!, companyId, from, to, {
        locationId: locationId ? [locationId] : undefined,
      });
    },
  );

  app.get(
    "/isp/settings",
    {
      preHandler: guard(PERMISSIONS.ISP_VIEW),
      schema: {
        tags,
        summary: "Reminders, and what happens to short outages",
        response: { 200: ispAlertsSchema },
      },
    },
    async (request) => isp.alerts(await isp.requireIsp(request.ctx!)),
  );

  app.put(
    "/isp/settings",
    {
      preHandler: guard(PERMISSIONS.ISP_MANAGE),
      schema: {
        tags,
        summary: "Set when to chase a missing SR and an expiring plan",
        body: ispAlertsSchema,
        response: { 200: ispAlertsSchema },
      },
    },
    async (request) => {
      const companyId = await isp.requireIsp(request.ctx!);
      const saved = await isp.saveAlerts(companyId, request.body);
      await recordAudit(request, request.ctx!, { action: "isp.settings", details: saved });
      return saved;
    },
  );
}
