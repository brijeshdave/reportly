// Author: Brijesh Dave <https://github.com/brijeshdave>
// Where each setting sits on the Settings page, and what it is called there.
//
// Placing is by name with a fallback, never a filter: a setting nobody placed still shows
// under Other. A list that had to be kept by hand once hid whole settings from everyone.
import {
  ALL_SETTING_DEFS,
  type SettingDef,
  describeSettingSchema,
  featureForSetting,
  humanizeKey,
} from "@reportly/shared";

const TITLES: Record<string, string> = {
  "auth.passwordPolicy": "Password rules",
  "auth.session": "How long people stay signed in",
  "auth.rateLimit": "Sign-in attempts",
  "auth.passwordReset": "Forgotten passwords",
  "auth.invite": "Invitations",
  "auth.twoFactor": "Two-factor sign-in",
  "access.systemRoles": "System roles",
  "general.timezone": "Time zone",
  "ui.theme": "Theme",
  "ui.tableDefaults": "Tables",
  "ui.toasts": "Pop-up messages",
  "ui.packExport": "Management pack export",
  "journal.plannedWork": "Planned work",
  "reports.appraisal": "Points from the team below",
  "reports.entry": "Filing entries",
  "reports.lock": "Locked period",
  "tasks.points": "Task points",
  "tasks.dueDates": "Task due dates",
  "shifts.stateColors": "Rota colours",
  "memos.rules": "Memo types and reminders",
  "isp.alerts": "Outage and renewal alerts",
  "channels.providers": "SMS, WhatsApp, Telegram and Discord accounts",
  "channels.transactional": "Which account emails are sent",
  "channels.verification": "Verification codes",
  "notifications.delivery": "Delivery",
  "notifications.inactivity": "Inactivity reminders",
  "notifications.matrix": "Who is told about what",
  "messages.retention": "How long sent messages are kept",
  "storage.uploads": "Uploads",
  "backups.database": "Database backups",
  "backups.files": "File backups",
  "logging.sinks": "Where logs are written",
  "logging.levels": "Log detail",
  "logging.retention": "How long logs are kept",
  "logging.buffer": "Log batching",
  "debug.mode": "Debug mode",
};

/** What a setting is called on screen. */
export function settingTitle(def: SettingDef): string {
  const feature = featureForSetting(def.namespace, def.key);
  return feature?.label ?? TITLES[`${def.namespace}.${def.key}`] ?? humanizeKey(def.key);
}

export interface SettingSection {
  id: string;
  label: string;
  group: string;
  defs: SettingDef[];
}

const PLACES: { id: string; label: string; group: string }[] = [
  { id: "general", label: "Time zone", group: "General" },
  { id: "ui", label: "Appearance", group: "General" },
  { id: "features", label: "Feature defaults", group: "General" },
  { id: "auth", label: "Sign-in", group: "People" },
  { id: "access", label: "Access", group: "People" },
  { id: "journal", label: "Journal", group: "Work" },
  { id: "reports", label: "Reports", group: "Work" },
  { id: "tasks", label: "Tasks", group: "Work" },
  { id: "shifts", label: "Shifts", group: "Work" },
  { id: "memos", label: "Memos", group: "Work" },
  { id: "isp", label: "Internet links", group: "Work" },
  { id: "notifications", label: "Notifications", group: "Messages" },
  { id: "channels", label: "Channels", group: "Messages" },
  { id: "messages", label: "Sent messages", group: "Messages" },
  { id: "storage", label: "Uploads", group: "System" },
  { id: "backups", label: "Backups", group: "System" },
  { id: "logging", label: "Logging", group: "System" },
  { id: "debug", label: "Debug", group: "System" },
];

function sectionIdOf(def: SettingDef): string {
  // One switch each, in three namespaces. Together they are one short page.
  if (featureForSetting(def.namespace, def.key)) return "features";
  if (def.namespace === "ui" && def.key === "packExport") return "reports";
  return def.namespace;
}

/** Drawn by a screen of its own, or by the debug and notification cards. */
const HAS_OWN_CARD = new Set(["notifications.matrix", "debug.mode"]);

/** The sections in the order they are listed, with every setting in exactly one. */
export const SETTING_SECTIONS: SettingSection[] = (() => {
  const byId = new Map<string, SettingDef[]>();
  for (const def of ALL_SETTING_DEFS) {
    // One with no fields to draw would be an empty card with a Save that saves nothing.
    const drawable =
      HAS_OWN_CARD.has(`${def.namespace}.${def.key}`) ||
      describeSettingSchema(def.schema).length > 0;
    if (!drawable) continue;
    const id = sectionIdOf(def);
    byId.set(id, [...(byId.get(id) ?? []), def]);
  }
  const placed = PLACES.filter((p) => byId.has(p.id));
  const others = [...byId.keys()].filter((id) => !PLACES.some((p) => p.id === id));
  return [...placed, ...others.map((id) => ({ id, label: humanizeKey(id), group: "Other" }))].map(
    (place) => ({ ...place, defs: byId.get(place.id)! }),
  );
})();

/** The settings a search finds, by title, description or the name of a field. */
export function matchingSettings(section: SettingSection, query: string): SettingDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return section.defs.filter((def) => {
    const text = [
      section.label,
      settingTitle(def),
      def.description,
      ...describeSettingSchema(def.schema).map((f) => f.label),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
