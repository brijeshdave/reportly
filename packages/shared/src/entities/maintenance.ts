// Author: Brijesh Dave <https://github.com/brijeshdave>
// Maintenance mode: the app closed to everybody but those allowed to work in it.
import { z } from "zod";

/** How long people already working are warned, unless said otherwise. */
export const MAINTENANCE_WARNING_MINUTES = 5;

/** What anybody may know about it, signed in or not. */
export const maintenanceSchema = z.object({
  /** `planned` is announced and still open; `on` is closed. */
  phase: z.enum(["off", "planned", "on"]),
  /** Seconds left before a planned one starts, by the server's clock. */
  startsInSeconds: z.number().int(),
  startsAt: z.string().nullable(),
  expectedEnd: z.string().nullable(),
  message: z.string().nullable(),
  reason: z.enum(["planned", "restore"]),
  /** The database is being replaced right now, so nobody at all can be served. */
  restoring: z.boolean(),
});
export type Maintenance = z.infer<typeof maintenanceSchema>;

export const saveMaintenanceSchema = z.object({
  message: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .default(null)
    .transform((text) => text || null),
  expectedEnd: z.iso.datetime({ offset: true, message: "Pick a time." }).nullable().default(null),
  /** Only for starting it. Nought starts it at once. */
  warnMinutes: z
    .number({ message: "Type a number." })
    .int("Whole minutes only.")
    .min(0)
    .max(120, "Two hours at most.")
    .default(MAINTENANCE_WARNING_MINUTES),
});
export type SaveMaintenance = z.input<typeof saveMaintenanceSchema>;
