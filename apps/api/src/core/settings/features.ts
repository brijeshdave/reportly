// Author: Brijesh Dave <https://github.com/brijeshdave>
// Reading the feature switches. In core because every feature asks, and a feature
// may not import another one to do it.
import {
  FEATURE_SWITCHES,
  type FeatureId,
  type FeatureStates,
  featureById,
} from "@reportly/shared";

import { getCompanySetting, getSystemSetting } from "@/core/settings/service.js";

/** Whether one company has one feature on: its own answer, else the installation's. */
export async function isFeatureOn(id: FeatureId, companyId: string): Promise<boolean> {
  const { def } = featureById(id);
  const value = (await getCompanySetting(def, companyId)) ?? (await getSystemSetting(def));
  return value.enabled;
}

/** Every switch at once. With no company picked, nothing optional is on. */
export async function featureStates(companyId: string | null): Promise<FeatureStates> {
  const entries = await Promise.all(
    FEATURE_SWITCHES.map(
      async ({ id }) => [id, companyId ? await isFeatureOn(id, companyId) : false] as const,
    ),
  );
  return Object.fromEntries(entries) as FeatureStates;
}
