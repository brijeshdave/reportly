// Author: Brijesh Dave <https://github.com/brijeshdave>
// Maintenance mode: whether it is on, which anybody may ask, and the switch.
import { PERMISSIONS, maintenanceSchema, saveMaintenanceSchema } from "@reportly/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";

import { recordAudit } from "@/core/audit.js";
import { maintenance } from "@/core/maintenance-mode.js";
import * as service from "@/features/maintenance/service.js";

const tags = ["Maintenance mode"];

export async function maintenanceRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = [
    app.authenticate,
    app.companyContext,
    app.requirePermission(PERMISSIONS.MAINTENANCE_MANAGE),
  ];

  app.get(
    "/maintenance",
    {
      schema: {
        tags,
        summary: "Whether the app is closed for maintenance. Needs no sign-in",
        response: { 200: maintenanceSchema },
      },
    },
    async (_request, reply) => {
      reply.header("cache-control", "no-store");
      return maintenance();
    },
  );

  app.put(
    "/maintenance",
    {
      preHandler: guard,
      schema: {
        tags,
        summary: "Start maintenance mode, or change what it says",
        body: saveMaintenanceSchema,
        response: { 200: maintenanceSchema },
      },
    },
    async (request) => {
      const before = await maintenance();
      const after = await service.save(request.body);
      await recordAudit(request, request.ctx!, {
        action: before.phase === "off" ? "maintenance.start" : "maintenance.update",
        before,
        after,
      });
      return after;
    },
  );

  app.delete(
    "/maintenance",
    {
      preHandler: guard,
      schema: {
        tags,
        summary: "End maintenance mode and let everybody back in",
        response: { 200: maintenanceSchema },
      },
    },
    async (request) => {
      const before = await maintenance();
      const after = await service.end();
      await recordAudit(request, request.ctx!, { action: "maintenance.end", before, after });
      return after;
    },
  );
}
