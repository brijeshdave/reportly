// Author: Brijesh Dave <https://github.com/brijeshdave>
// Everything the Settings search can find: each setting, every field and choice inside it,
// each kind of notification, and the setup screens that live elsewhere in the app.
import {
  type AuthContext,
  FEATURE_SWITCHES,
  NOTIFICATION_TYPES,
  PERMISSIONS,
  type Permission,
  can,
  describeSettingSchema,
} from "@reportly/shared";

import {
  SETTING_SECTIONS,
  settingAnchor,
  settingTitle,
} from "@/components/settings/setting-titles.js";

export interface SettingHit {
  id: string;
  label: string;
  /** Where it is, as somebody would walk there. */
  where: string;
  /** What else to match on: descriptions, choices, and what people call it. */
  words: string;
  target: { section: string; anchor: string } | { to: string; tab?: string };
  permission?: Permission;
}

/** What people type for a setting that calls itself something else. */
const ALSO_CALLED: Record<string, string> = {
  "auth.twoFactor": "2fa two factor otp authenticator mfa security",
  "auth.session": "logout log out timeout session expiry",
  "auth.rateLimit": "lockout locked brute force login attempts",
  "auth.passwordReset": "reset password forgot",
  "auth.passwordPolicy": "password length strength expiry",
  "auth.invite": "invite link",
  "ui.theme": "dark light mode colour color palette",
  "ui.tableDefaults": "rows page size density",
  "ui.menu": "sidebar navigation collapse expand fold",
  "ui.toasts": "toast popup alert position",
  "general.timezone": "time zone clock country",
  "channels.providers": "twilio sms whatsapp telegram discord token",
  "channels.transactional": "email mail",
  "notifications.delivery": "email whatsapp telegram discord sms mobile",
  "storage.uploads": "file attachment size limit",
  "logging.levels": "debug verbose",
  "reports.lock": "freeze month close",
  "reports.entry": "grace days late",
};

const ELSEWHERE: Omit<SettingHit, "id">[] = [
  {
    label: "Printer counter reminders",
    where: "Print log › Setup",
    words:
      "print log lock edit change correct days remind time site manager head of department hod grace printers",
    target: { to: "/print-log", tab: "setup" },
    permission: PERMISSIONS.PRINT_LOG_MANAGE,
  },
  {
    label: "Storage log volumes and reminders",
    where: "Storage log › Setup",
    words: "nas server volume days remind",
    target: { to: "/storage-log", tab: "setup" },
    permission: PERMISSIONS.STORAGE_LOG_MANAGE,
  },
  {
    label: "Snipe-IT connection and fields",
    where: "Snipe-IT sync › Setup",
    words:
      "snipeit token api address map field daily hourly interval every hours automatic schedule sync device",
    target: { to: "/device-sync", tab: "setup" },
    permission: PERMISSIONS.DEVICE_SYNC_MANAGE,
  },
  {
    label: "Snipe-IT categories",
    where: "Snipe-IT sync › Categories",
    words: "snipeit sync only update leave out printers",
    target: { to: "/device-sync", tab: "categories" },
    permission: PERMISSIONS.DEVICE_SYNC_MANAGE,
  },
  {
    label: "Snipe-IT name matching",
    where: "Snipe-IT sync › Matching",
    words: "snipeit site location department type match alias",
    target: { to: "/device-sync", tab: "matching" },
    permission: PERMISSIONS.DEVICE_SYNC_MANAGE,
  },
  {
    label: "Shared webhooks for internet links",
    where: "Internet links › Setup",
    words: "isp uptime kuma monitor notification secret",
    target: { to: "/isp", tab: "setup" },
    permission: PERMISSIONS.ISP_WEBHOOKS,
  },
  {
    label: "Short internet outages",
    where: "Internet links › Setup",
    words: "isp auto resolve seconds minutes hold alert",
    target: { to: "/isp", tab: "setup" },
    permission: PERMISSIONS.ISP_MANAGE,
  },
  {
    label: "Internet link alerts",
    where: "Internet links › Setup",
    words: "isp outage webhook expiry sr",
    target: { to: "/isp", tab: "setup" },
    permission: PERMISSIONS.ISP_MANAGE,
  },
  {
    label: "Memo templates",
    where: "Memos › Templates",
    words: "warning reminder letter ready made wording",
    target: { to: "/memos", tab: "templates" },
    permission: PERMISSIONS.MEMOS_TEMPLATES,
  },
  {
    label: "Memo types and reminders",
    where: "Memos › Setup",
    words: "warning discipline",
    target: { to: "/memos", tab: "setup" },
    permission: PERMISSIONS.MEMOS_MANAGE,
  },
  {
    label: "Severities, statuses, categories and device types",
    where: "Journal setup",
    words: "journal severity status category device type config",
    target: { to: "/journal-config" },
    permission: PERMISSIONS.JOURNAL_CONFIG_MANAGE,
  },
  {
    label: "Site managers and locations",
    where: "Companies › Locations",
    words: "site location branch company manager",
    target: { to: "/companies" },
    permission: PERMISSIONS.COMPANIES_READ,
  },
  {
    label: "Roles and permissions",
    where: "People & access › Roles",
    words: "role permission access rights",
    target: { to: "/roles" },
    permission: PERMISSIONS.ROLES_READ,
  },
  {
    label: "Groups",
    where: "People & access › Groups",
    words: "group role members",
    target: { to: "/groups" },
    permission: PERMISSIONS.GROUPS_READ,
  },
  {
    label: "Tags",
    where: "System › Tags",
    words: "tag label colour",
    target: { to: "/tags" },
    permission: PERMISSIONS.TAGS_MANAGE,
  },
  {
    label: "Single sign-on",
    where: "System › Single sign-on",
    words: "sso saml oidc azure google microsoft login provider",
    target: { to: "/settings/sso" },
    permission: PERMISSIONS.SETTINGS_READ,
  },
  {
    label: "Backups and restore",
    where: "System › Backups",
    words: "backup restore dump download",
    target: { to: "/backups" },
    permission: PERMISSIONS.BACKUPS_MANAGE,
  },
  {
    label: "Maintenance mode",
    where: "System › Maintenance mode",
    words: "maintenance close shut lock downtime banner warning restore",
    target: { to: "/settings/maintenance" },
    permission: PERMISSIONS.MAINTENANCE_MANAGE,
  },
  ...FEATURE_SWITCHES.map((feature) => ({
    label: `${feature.label}: on or off`,
    where: "System › Features",
    words: `feature switch enable disable module ${feature.description}`,
    target: { to: "/settings/features" },
    permission: PERMISSIONS.FEATURES_MANAGE,
  })),
];

const HITS: SettingHit[] = [
  ...SETTING_SECTIONS.flatMap((section) =>
    section.defs.flatMap((def) => {
      const title = settingTitle(def);
      const key = `${def.namespace}.${def.key}`;
      const target = { section: section.id, anchor: settingAnchor(def) };
      const about = `${section.label} ${title} ${def.description} ${ALSO_CALLED[key] ?? ""}`;
      return [
        {
          id: key,
          label: title,
          where: `${section.group} › ${section.label}`,
          words: about,
          target,
        },
        ...describeSettingSchema(def.schema)
          // A lone tick box says what its setting is called, so it would only repeat it.
          .filter((field) => field.key !== "enabled")
          .map((field) => ({
            id: `${key}.${field.key}`,
            label: field.label,
            where: `${section.label} › ${title}`,
            words: `${about} ${(field.options ?? []).join(" ")}`,
            target,
          })),
      ];
    }),
  ),
  ...NOTIFICATION_TYPES.map((type) => ({
    id: `notice.${type.type}`,
    label: type.label,
    where: "Notifications › Who is told about what",
    words: `notification alert email ${type.description}`,
    target: { section: "notifications", anchor: "setting-notifications-matrix" },
  })),
  ...ELSEWHERE.map((hit, i) => ({ ...hit, id: `page.${i}` })),
];

export const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const INDEX = HITS.map((hit) => {
  const label = plain(hit.label);
  const all = `${label} ${plain(hit.where)} ${plain(hit.words)}`;
  // Run together as well, so "timezone" and "time zone" find the same thing.
  return { hit, label, all: `${all} ${all.replace(/ /g, "")}` };
});

/** Every item holding all the words typed, the ones named so first. */
export function searchSettings(
  query: string,
  ctx: Pick<AuthContext, "permissions" | "isSuperadmin">,
): SettingHit[] {
  const words = plain(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const rank = (label: string) =>
    label.startsWith(words[0]!) ? 0 : words.every((w) => label.includes(w)) ? 1 : 2;
  return INDEX.filter(
    ({ hit, all }) =>
      words.every((word) => all.includes(word)) && (!hit.permission || can(ctx, hit.permission)),
  )
    .map((entry) => ({ hit: entry.hit, rank: rank(entry.label) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ hit }) => hit);
}
