// Author: Brijesh Dave <https://github.com/brijeshdave>
// Starting, changing and ending maintenance mode.
import { ERROR_CODES, type Maintenance, type saveMaintenanceSchema } from "@reportly/shared";
import type { z } from "zod";

import { AppError } from "@/core/errors.js";
import { endMaintenance, maintenance, setMaintenance } from "@/core/maintenance-mode.js";

export type MaintenanceInput = z.output<typeof saveMaintenanceSchema>;

/**
 * Start it, or change what an announced or running one says.
 *
 * One already announced keeps its time, unless it is to start at once.
 */
export async function save(input: MaintenanceInput, now = new Date()): Promise<Maintenance> {
  if (input.expectedEnd && Date.parse(input.expectedEnd) <= now.getTime()) {
    const message = "That is in the past.";
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Check the time.", undefined, {
      expectedEnd: message,
    });
  }
  const current = await maintenance(now);
  const keeps = current.phase === "on" || (current.phase === "planned" && input.warnMinutes > 0);
  await setMaintenance({
    startsAt:
      keeps && current.startsAt
        ? current.startsAt
        : new Date(now.getTime() + input.warnMinutes * 60_000).toISOString(),
    expectedEnd: input.expectedEnd,
    message: input.message,
    reason: current.phase === "on" ? current.reason : "planned",
  });
  return maintenance();
}

export async function end(): Promise<Maintenance> {
  if ((await maintenance()).restoring) {
    throw new AppError(409, ERROR_CODES.CONFLICT, "Wait for the restore to finish.");
  }
  await endMaintenance();
  return maintenance();
}
