// Author: Brijesh Dave <https://github.com/brijeshdave>
// The Features screen: every switch, for every company, in one place.
import {
  ERROR_CODES,
  PERMISSIONS,
  companyFeaturesSchema,
  featureById,
  featureIdSchema,
  setFeatureSchema,
} from "@reportly/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { recordAudit } from "@/core/audit.js";
import { hasCompanyAccess } from "@/core/auth/context.js";
import { AppError } from "@/core/errors.js";
import { featureStates } from "@/core/settings/features.js";
import { getCompanySetting, getSystemSetting, setCompanySetting } from "@/core/settings/service.js";
import { allCompanies, getCompanyById } from "@/features/companies/repo.js";

export async function featureRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const guard = [
    app.authenticate,
    app.companyContext,
    app.requirePermission(PERMISSIONS.FEATURES_MANAGE),
  ];

  app.get(
    "/features",
    {
      preHandler: guard,
      schema: {
        tags: ["Settings"],
        summary: "Which features each company has switched on",
        response: { 200: z.array(companyFeaturesSchema) },
      },
    },
    async (request) => {
      const rows = [];
      for (const company of await allCompanies()) {
        // A superadmin reaches every company. A custom role holding the permission
        // still only sees the companies its holder belongs to.
        if (!(await hasCompanyAccess(request.authUserId!, company.id))) continue;
        rows.push({
          companyId: company.id,
          companyName: company.name,
          features: await featureStates(company.id),
        });
      }
      return rows;
    },
  );

  app.put(
    "/companies/:companyId/features/:featureId",
    {
      preHandler: guard,
      schema: {
        tags: ["Settings"],
        summary: "Switch one feature on or off for one company",
        description:
          "Nothing is deleted when a feature goes off: its data is out of reach until it " +
          "comes back. Whatever else the feature configures is left as it was.",
        params: z.object({ companyId: z.guid(), featureId: featureIdSchema }),
        body: setFeatureSchema,
        response: { 200: companyFeaturesSchema },
      },
    },
    async (request) => {
      const { companyId, featureId } = request.params;
      if (!(await hasCompanyAccess(request.authUserId!, companyId))) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, "No access to this company");
      }
      const company = await getCompanyById(companyId);
      if (!company) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Company not found");

      const { def } = featureById(featureId);
      const before = (await getCompanySetting(def, companyId)) ?? (await getSystemSetting(def));
      const after = await setCompanySetting(def, companyId, {
        ...before,
        enabled: request.body.enabled,
      });
      await recordAudit(request, request.ctx!, {
        action: "company.feature.switch",
        companyId,
        details: { feature: featureId, enabled: request.body.enabled },
        before,
        after,
      });
      return { companyId, companyName: company.name, features: await featureStates(companyId) };
    },
  );
}
