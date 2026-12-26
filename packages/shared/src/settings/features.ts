// Author: Brijesh Dave <https://github.com/brijeshdave>
// The one list of features a company can have switched on or off.
//
// The Features screen draws it, `/me` reports it, the sidebar hides by it and the
// API refuses by it. A feature belongs here from the day it works, and not before:
// a switch for something that does not exist is a promise the screen cannot keep.
import { z } from "zod";

import {
  DEVICE_ENTRY_FEATURE,
  DEVICE_SYNC_FEATURE,
  PARTS_MODULE,
  PRINT_LOG_FEATURE,
  STORAGE_LOG_FEATURE,
  ISP_FEATURE,
  PACK_EXPORT_FEATURE,
  MEMOS_FEATURE,
  PAGE_SEARCH_FEATURE,
  type SettingDef,
  type partsModuleSchema,
  type featureSwitchSchema,
} from "@/settings/registry.js";

export const FEATURE_IDS = [
  "parts",
  "deviceEntry",
  "deviceSync",
  "printLog",
  "storageLog",
  "ispMonitoring",
  "packExport",
  "memos",
  "pageSearch",
] as const;
export type FeatureId = (typeof FEATURE_IDS)[number];
export const featureIdSchema = z.enum(FEATURE_IDS);

/** Every switch is a setting with an `enabled`, whatever else it configures. */
type SwitchDef = SettingDef<typeof partsModuleSchema> | SettingDef<typeof featureSwitchSchema>;

export interface FeatureSwitch {
  id: FeatureId;
  def: SwitchDef;
  label: string;
  description: string;
  /** Sidebar entries that go away with it. */
  nav: readonly string[];
}

export const FEATURE_SWITCHES: readonly FeatureSwitch[] = [
  {
    id: "parts",
    def: PARTS_MODULE,
    label: "Cartridges",
    description:
      "Track refillable and repairable parts as they cycle between the shelf, a machine and the workshop.",
    nav: ["/cartridges", "/cartridges/setup"],
  },
  {
    id: "deviceEntry",
    def: DEVICE_ENTRY_FEATURE,
    label: "Manual device entry",
    description:
      "Let people add devices by hand or from a spreadsheet. Off, the register can still be read and edited, but nothing new can be typed into it.",
    nav: [],
  },
  {
    id: "deviceSync",
    def: DEVICE_SYNC_FEATURE,
    label: "Snipe-IT sync",
    description:
      "Fill the device register from Snipe-IT, one way. Nothing is ever written back to it.",
    nav: ["/device-sync"],
  },
  {
    id: "printLog",
    def: PRINT_LOG_FEATURE,
    label: "Print log",
    description:
      "Read the page counter of chosen printers once a day, with graphs and reports of what was printed.",
    nav: ["/print-log"],
  },
  {
    id: "storageLog",
    def: STORAGE_LOG_FEATURE,
    label: "Storage log",
    description:
      "Record how full each volume on a NAS or server is once a day, with warnings, a forecast and reports.",
    nav: ["/storage-log"],
  },
  {
    id: "ispMonitoring",
    def: ISP_FEATURE,
    label: "Internet links",
    description:
      "Keep every ISP link with its details, log it going up and down from a monitoring tool, and track what was done.",
    nav: ["/isp", "/isp/outages", "/isp/graphs"],
  },
  {
    id: "packExport",
    def: PACK_EXPORT_FEATURE,
    label: "Management pack data",
    description:
      "Export a month's figures from the management pack as JSON, Excel, CSV or Markdown, for an AI or another tool.",
    nav: [],
  },
  {
    id: "memos",
    def: MEMOS_FEATURE,
    label: "Memos",
    description:
      "Let managers issue written reminders and warnings to their people, who acknowledge and answer them.",
    nav: ["/memos"],
  },
  {
    id: "pageSearch",
    def: PAGE_SEARCH_FEATURE,
    label: "Find a page",
    description:
      "A search in the top bar, also opened with Ctrl+K, that goes straight to any page or setting a person may open.",
    nav: [],
  },
];

/** The switch a setting carries, if it is one. */
export function featureForSetting(namespace: string, key: string): FeatureSwitch | undefined {
  return FEATURE_SWITCHES.find((f) => f.def.namespace === namespace && f.def.key === key);
}

export function featureById(id: FeatureId): FeatureSwitch {
  return FEATURE_SWITCHES.find((f) => f.id === id)!;
}

/** Which features the active company has on. */
export const featureStatesSchema = z.record(featureIdSchema, z.boolean());
export type FeatureStates = z.infer<typeof featureStatesSchema>;

export const companyFeaturesSchema = z.object({
  companyId: z.string(),
  companyName: z.string(),
  features: featureStatesSchema,
});
export type CompanyFeatures = z.infer<typeof companyFeaturesSchema>;

export const setFeatureSchema = z.object({ enabled: z.boolean() });

/** Sidebar entries to leave out, given what the company has on. */
export function hiddenNavFor(states: FeatureStates): string[] {
  return FEATURE_SWITCHES.filter((f) => !states[f.id]).flatMap((f) => [...f.nav]);
}
