// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync API. The stored token is never in a response, only whether there is one.
import {
  PERMISSIONS,
  type Permission,
  deviceSyncConfigSchema,
  previewSyncSchema,
  saveDeviceSyncSchema,
  snipeOptionsSchema,
  syncRunSchema,
  syncRunSummarySchema,
  syncTargetsSchema,
} from "@reportly/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import * as sync from "@/features/device-sync/service.js";

const runParams = z.object({ id: z.guid() });
const tags = ["Device sync"];

export async function deviceSyncRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = (permission: Permission) => [
    app.authenticate,
    app.companyContext,
    app.requirePermission(permission),
  ];

  app.get(
    "/device-sync",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_VIEW),
      schema: {
        tags,
        summary: "The company's Snipe-IT connection and field mapping",
        response: { 200: deviceSyncConfigSchema },
      },
    },
    async (request) => sync.getConfig(await sync.requireDeviceSync(request.ctx!)),
  );

  app.put(
    "/device-sync",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_MANAGE),
      schema: {
        tags,
        summary: "Save the Snipe-IT connection and field mapping",
        description:
          "Leave `token` out to keep the stored one. A changed address needs it again, so a " +
          "token is never sent somewhere it was not given for.",
        body: saveDeviceSyncSchema,
        response: { 200: deviceSyncConfigSchema },
      },
    },
    async (request) => {
      const companyId = await sync.requireDeviceSync(request.ctx!);
      const before = await sync.getConfig(companyId);
      const after = await sync.saveConfig(companyId, request.body);
      await recordAudit(request, request.ctx!, {
        action: "device-sync.configure",
        details: { tokenChanged: request.body.token !== undefined },
        before,
        after,
      });
      return after;
    },
  );

  app.get(
    "/device-sync/options",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_MANAGE),
      schema: {
        tags,
        summary: "Custom fields, companies and categories, read from Snipe-IT now",
        response: { 200: snipeOptionsSchema },
      },
    },
    async (request) => sync.options(await sync.requireDeviceSync(request.ctx!)),
  );

  app.get(
    "/device-sync/targets",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_MANAGE),
      schema: {
        tags,
        summary: "The types, sites and departments a Snipe-IT name can be matched to",
        response: { 200: syncTargetsSchema },
      },
    },
    async (request) => sync.targets(await sync.requireDeviceSync(request.ctx!)),
  );

  app.get(
    "/device-sync/runs",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_VIEW),
      schema: {
        tags,
        summary: "The latest sync runs",
        response: { 200: z.array(syncRunSummarySchema) },
      },
    },
    async (request) => sync.listRuns(await sync.requireDeviceSync(request.ctx!)),
  );

  app.get(
    "/device-sync/runs/:id",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_VIEW),
      schema: {
        tags,
        summary: "One run, with every change it proposes or made",
        params: runParams,
        response: { 200: syncRunSchema },
      },
    },
    async (request) => sync.getRun(request.params.id, await sync.requireDeviceSync(request.ctx!)),
  );

  app.post(
    "/device-sync/preview",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_RUN),
      schema: {
        tags,
        summary: "Compare with Snipe-IT and list what would change. Changes nothing.",
        body: previewSyncSchema,
        response: { 201: syncRunSchema },
      },
    },
    async (request, reply) => {
      const companyId = await sync.requireDeviceSync(request.ctx!);
      const run = await sync.preview(companyId, request.ctx!.userId, request.body.removeOthers);
      reply.status(201);
      return run;
    },
  );

  app.post(
    "/device-sync/sync-now",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_RUN),
      schema: {
        tags,
        summary: "Sync now: compare and apply in the background, without a preview",
        description:
          "Needs one sync to have been previewed and applied before. Never removes a " +
          "device. Answers at once; `running` turns false when it has finished. 409 while " +
          "another sync is running.",
        response: { 202: deviceSyncConfigSchema },
      },
    },
    async (request, reply) => {
      const companyId = await sync.requireDeviceSync(request.ctx!);
      const config = await sync.syncNow(companyId, request.ctx!.userId);
      await recordAudit(request, request.ctx!, { action: "device-sync.sync-now" });
      reply.status(202);
      return config;
    },
  );

  app.post(
    "/device-sync/runs/:id/apply",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_RUN),
      schema: {
        tags,
        summary: "Apply a previewed run",
        description:
          "Exactly the changes the preview listed. A device edited since is left alone and " +
          "the run says so.",
        params: runParams,
        response: { 200: syncRunSchema },
      },
    },
    async (request) => {
      const companyId = await sync.requireDeviceSync(request.ctx!);
      const run = await sync.apply(request.params.id, companyId);
      await recordAudit(request, request.ctx!, {
        action: "device-sync.apply",
        details: { runId: run.id, ...run.counts },
      });
      return run;
    },
  );

  app.post(
    "/device-sync/runs/:id/restore",
    {
      preHandler: guard(PERMISSIONS.DEVICE_SYNC_RUN),
      schema: {
        tags,
        summary: "Undo the latest applied run",
        description:
          "Puts back each field the run changed and removes the devices it added. Anything " +
          "edited or used since is kept, and counted.",
        params: runParams,
        response: {
          200: z.object({
            restored: z.number().int(),
            removed: z.number().int(),
            kept: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      const companyId = await sync.requireDeviceSync(request.ctx!);
      const result = await sync.restore(request.params.id, companyId);
      await recordAudit(request, request.ctx!, {
        action: "device-sync.restore",
        details: { runId: request.params.id, ...result },
      });
      return result;
    },
  );
}
