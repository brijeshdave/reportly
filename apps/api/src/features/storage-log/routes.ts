// Author: Brijesh Dave <https://github.com/brijeshdave>
// Daily storage log API. Every size is in GB, whatever unit a volume is shown in.
import {
  PERMISSIONS,
  type Permission,
  createVolumeSchema,
  dailyLogSettingsSchema,
  logDaySchema,
  saveStorageSheetSchema,
  storageSheetSchema,
  storageSummarySchema,
  storageVolumeSchema,
  updateVolumeSchema,
} from "@reportly/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import { getDailyLogSettings, saveDailyLogSettings } from "@/core/daily-log.js";
import * as storageLog from "@/features/storage-log/service.js";

const tags = ["Storage log"];
const idParams = z.object({ id: z.guid() });

export async function storageLogRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = (permission: Permission) => [
    app.authenticate,
    app.companyContext,
    app.requirePermission(permission),
  ];

  app.get(
    "/storage-log/sheet",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_VIEW),
      schema: {
        tags,
        summary: "One day's storage figures, today's unless a day is given",
        querystring: z.object({ day: logDaySchema.optional() }),
        response: { 200: storageSheetSchema },
      },
    },
    async (request) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      return storageLog.sheet(request.ctx!, companyId, request.query.day);
    },
  );

  app.put(
    "/storage-log/sheet/:day",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_LOG),
      schema: {
        tags,
        summary: "Record how much of each volume was used on a day",
        description:
          "Only the volumes sent are touched, and either all of them are saved or none. A " +
          "refusal names each volume at fault under `fields`, by its id. Changing a figure " +
          "already there needs `storage-log:correct`, unless it is your own from today.",
        params: z.object({ day: logDaySchema }),
        body: saveStorageSheetSchema,
        response: { 200: storageSheetSchema },
      },
    },
    async (request) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const { day } = request.params;
      const { entries } = request.body;
      const result = await storageLog.saveSheet(request.ctx!, companyId, day, entries);
      await recordAudit(request, request.ctx!, {
        action: "storage-log.save",
        details: { day, entries },
      });
      return result;
    },
  );

  app.delete(
    "/storage-log/readings/:id",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_CORRECT),
      schema: {
        tags,
        summary: "Remove a day's figure",
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const details = await storageLog.removeReading(request.ctx!, companyId, request.params.id);
      await recordAudit(request, request.ctx!, { action: "storage-log.remove", details });
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/storage-log/volumes",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_VIEW),
      schema: {
        tags,
        summary: "The volumes being logged",
        response: { 200: z.array(storageVolumeSchema) },
      },
    },
    async (request) =>
      storageLog.volumes(request.ctx!, await storageLog.requireStorageLog(request.ctx!)),
  );

  app.post(
    "/storage-log/volumes",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_MANAGE),
      schema: {
        tags,
        summary: "Start logging a volume",
        description: "One taken off earlier comes back with its readings, matched by name.",
        body: createVolumeSchema,
        response: { 201: storageVolumeSchema },
      },
    },
    async (request, reply) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const created = await storageLog.addVolume(request.ctx!, companyId, request.body);
      await recordAudit(request, request.ctx!, {
        action: "storage-log.volume.add",
        details: { id: created.id, ...request.body },
      });
      return reply.status(201).send(created);
    },
  );

  app.put(
    "/storage-log/volumes/:id",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_MANAGE),
      schema: {
        tags,
        summary: "Change a volume's name, size or limits",
        description: "Readings already taken keep the size the volume had then.",
        params: idParams,
        body: updateVolumeSchema,
        response: { 200: storageVolumeSchema },
      },
    },
    async (request) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const { id } = request.params;
      const saved = await storageLog.updateVolume(request.ctx!, companyId, id, request.body);
      await recordAudit(request, request.ctx!, {
        action: "storage-log.volume.update",
        details: { id, ...request.body },
      });
      return saved;
    },
  );

  app.delete(
    "/storage-log/volumes/:id",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_MANAGE),
      schema: {
        tags,
        summary: "Stop logging a volume. Its readings are kept",
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const gone = await storageLog.removeVolume(request.ctx!, companyId, request.params.id);
      await recordAudit(request, request.ctx!, {
        action: "storage-log.volume.remove",
        details: { id: gone.id, device: gone.deviceName, name: gone.name },
      });
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/storage-log/settings",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_VIEW),
      schema: {
        tags,
        summary: "Which days readings are expected, and when to remind people",
        response: { 200: dailyLogSettingsSchema },
      },
    },
    async (request) =>
      getDailyLogSettings(await storageLog.requireStorageLog(request.ctx!), "storage"),
  );

  app.put(
    "/storage-log/settings",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_MANAGE),
      schema: {
        tags,
        summary: "Set which days readings are expected, and when to remind people",
        body: dailyLogSettingsSchema,
        response: { 200: dailyLogSettingsSchema },
      },
    },
    async (request) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const saved = await saveDailyLogSettings(companyId, "storage", request.body);
      await recordAudit(request, request.ctx!, { action: "storage-log.settings", details: saved });
      return saved;
    },
  );

  app.get(
    "/storage-log/summary",
    {
      preHandler: guard(PERMISSIONS.STORAGE_LOG_VIEW),
      schema: {
        tags,
        summary: "How full each volume is and how fast it is filling, for the graphs",
        querystring: z.object({
          from: logDaySchema,
          to: logDaySchema,
          locationId: z.guid().optional(),
        }),
        response: { 200: storageSummarySchema },
      },
    },
    async (request) => {
      const companyId = await storageLog.requireStorageLog(request.ctx!);
      const { from, to, locationId } = request.query;
      return storageLog.summary(
        request.ctx!,
        companyId,
        from,
        to,
        locationId ? { locationId: [locationId] } : {},
      );
    },
  );
}
