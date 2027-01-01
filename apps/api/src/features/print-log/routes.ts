// Author: Brijesh Dave <https://github.com/brijeshdave>
// Daily printer log API.
import {
  PERMISSIONS,
  type Permission,
  addPrintersSchema,
  printLogSettingsSchema,
  logDaySchema,
  loggedPrinterSchema,
  printSheetSchema,
  printSummarySchema,
  savePrintSheetSchema,
  setCounterSchema,
} from "@reportly/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import { getPrintLogSettings } from "@/core/daily-log.js";
import * as printLog from "@/features/print-log/service.js";

const tags = ["Print log"];

export async function printLogRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = (permission: Permission) => [
    app.authenticate,
    app.companyContext,
    app.requirePermission(permission),
  ];

  app.get(
    "/print-log/sheet",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_VIEW),
      schema: {
        tags,
        summary: "One day's printer counters, today's unless a day is given",
        querystring: z.object({ day: logDaySchema.optional() }),
        response: { 200: printSheetSchema },
      },
    },
    async (request) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      return printLog.sheet(request.ctx!, companyId, request.query.day);
    },
  );

  app.put(
    "/print-log/sheet/:day",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_LOG),
      schema: {
        tags,
        summary: "Record a day's counters",
        description:
          "Only the printers sent are touched, and either all of them are saved or none. A " +
          "refusal names each printer at fault under `fields`, by its device id. Changing a " +
          "reading already there needs `print-log:correct`, unless it is your own from today. " +
          "Saying a counter was reset needs `device-meter:reset`.",
        params: z.object({ day: logDaySchema }),
        body: savePrintSheetSchema,
        response: { 200: printSheetSchema },
      },
    },
    async (request) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      const { day } = request.params;
      const { entries } = request.body;
      const result = await printLog.saveSheet(request.ctx!, companyId, day, entries);
      await recordAudit(request, request.ctx!, {
        action: "print-log.save",
        details: { day, entries },
      });
      return result;
    },
  );

  app.delete(
    "/print-log/readings/:id",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_CORRECT),
      schema: {
        tags,
        summary: "Remove a day's reading",
        params: z.object({ id: z.guid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      const details = await printLog.removeReading(request.ctx!, companyId, request.params.id);
      await recordAudit(request, request.ctx!, { action: "print-log.remove", details });
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/print-log/printers",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_VIEW),
      schema: {
        tags,
        summary: "The printers being logged",
        response: { 200: z.array(loggedPrinterSchema) },
      },
    },
    async (request) =>
      printLog.printers(request.ctx!, await printLog.requirePrintLog(request.ctx!)),
  );

  app.post(
    "/print-log/printers",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_MANAGE),
      schema: {
        tags,
        summary: "Start logging printers, by name or every one of a type",
        body: addPrintersSchema,
        response: { 200: z.object({ added: z.number().int() }) },
      },
    },
    async (request) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      const added = await printLog.addPrinters(request.ctx!, companyId, request.body);
      await recordAudit(request, request.ctx!, {
        action: "print-log.printers.add",
        details: { ...request.body, added },
      });
      return { added };
    },
  );

  app.delete(
    "/print-log/printers/:deviceId",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_MANAGE),
      schema: {
        tags,
        summary: "Stop logging a printer. Its readings are kept",
        params: z.object({ deviceId: z.guid() }),
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      await printLog.removePrinter(request.ctx!, companyId, request.params.deviceId);
      await recordAudit(request, request.ctx!, {
        action: "print-log.printers.remove",
        details: request.params,
      });
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/print-log/printers/:deviceId/counter",
    {
      preHandler: guard(PERMISSIONS.DEVICE_METER_RESET),
      schema: {
        tags,
        summary: "Set a printer's counter to what its display says now",
        description:
          "Any number is accepted, higher or lower than the last. Pages are counted from it, " +
          "and the step to it is not pages. What it said before is kept with it.",
        params: z.object({ deviceId: z.guid() }),
        body: setCounterSchema,
        response: { 200: printSheetSchema },
      },
    },
    async (request) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      const { deviceId } = request.params;
      const set = await printLog.setCounter(request.ctx!, companyId, deviceId, request.body);
      await recordAudit(request, request.ctx!, {
        action: "print-log.set-counter",
        details: { deviceId, ...set, note: request.body.note },
      });
      return printLog.sheet(request.ctx!, companyId, undefined);
    },
  );

  app.get(
    "/print-log/settings",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_VIEW),
      schema: {
        tags,
        summary: "Which days readings are expected, and who is told when they are not taken",
        response: { 200: printLogSettingsSchema },
      },
    },
    async (request) => getPrintLogSettings(await printLog.requirePrintLog(request.ctx!)),
  );

  app.put(
    "/print-log/settings",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_MANAGE),
      schema: {
        tags,
        summary: "Set which days readings are expected, and who is told when they are not taken",
        body: printLogSettingsSchema,
        response: { 200: printLogSettingsSchema },
      },
    },
    async (request) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      const saved = await printLog.saveSettings(companyId, request.body);
      await recordAudit(request, request.ctx!, { action: "print-log.settings", details: saved });
      return saved;
    },
  );

  app.get(
    "/print-log/summary",
    {
      preHandler: guard(PERMISSIONS.PRINT_LOG_VIEW),
      schema: {
        tags,
        summary: "Pages printed over a span, for the graphs",
        description:
          "Pages are counted on the day they were read. Where days were missed, the next " +
          "reading carries all of them.",
        querystring: z.object({
          from: logDaySchema,
          to: logDaySchema,
          locationId: z.guid().optional(),
        }),
        response: { 200: printSummarySchema },
      },
    },
    async (request) => {
      const companyId = await printLog.requirePrintLog(request.ctx!);
      const { from, to, locationId } = request.query;
      return printLog.summary(
        request.ctx!,
        companyId,
        from,
        to,
        locationId ? { locationId: [locationId] } : {},
      );
    },
  );
}
