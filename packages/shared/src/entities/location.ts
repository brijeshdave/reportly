// Author: Brijesh Dave <https://github.com/brijeshdave>
// Location contract. Names are unique per company (enforced by the DB in Step 2);
// `isRemote` marks the auto-created "Remote" location, which can be neither
// deleted nor deactivated: it is the fallback for people without an office.
import { z } from "zod";

import { entityStatusSchema, nameSchema, timestampsSchema, uuidSchema } from "@/entities/common.js";

export const locationSchema = z
  .object({
    id: uuidSchema,
    companyId: uuidSchema,
    name: nameSchema,
    isRemote: z.boolean(),
    /** Inactive locations keep their group scopes but are not offered for new work. */
    status: entityStatusSchema,
    /** The reporting managers for this site: who hears when its daily work is not done. */
    managers: z.array(z.object({ id: z.string(), name: z.string() })),
  })
  .merge(timestampsSchema);

export type Location = z.infer<typeof locationSchema>;

export const createLocationSchema = z.object({
  companyId: uuidSchema,
  name: nameSchema,
});

export type CreateLocation = z.infer<typeof createLocationSchema>;

// companyId is immutable after creation; the name and the managers may change.
export const updateLocationSchema = z.object({
  name: nameSchema.optional(),
  /** Replaces the whole set. Left out, they stay as they are. */
  managerIds: z.array(z.string()).max(20).optional(),
});

export type UpdateLocation = z.infer<typeof updateLocationSchema>;
