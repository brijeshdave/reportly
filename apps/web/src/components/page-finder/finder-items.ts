// Author: Brijesh Dave <https://github.com/brijeshdave>
// Everything the page finder can open.
//
// The menu and the settings bring themselves. What is only reachable from inside a page,
// a tab or a "new" form, is listed here. `finder-items.test.ts` reads the router and the
// pages, and fails when one of theirs is missing, so a new screen cannot be forgotten.
import {
  type AuthContext,
  type FeatureStates,
  PERMISSIONS,
  type Permission,
  can,
  hiddenNavFor,
} from "@reportly/shared";
import { type LucideIcon, Plus, Settings2, User } from "lucide-react";

import { visibleNavGroups } from "@/components/nav-items.js";
import { plain, searchSettings } from "@/components/settings/setting-search.js";

export interface FinderItem {
  id: string;
  label: string;
  /** Where it is, as somebody would walk there. */
  where: string;
  icon?: LucideIcon;
  words?: string;
  target: { to: string; tab?: string; hash?: string };
}

interface Inside {
  /** The menu entry it belongs to. Hidden whenever that is. */
  page: string;
  label: string;
  to?: string;
  tab?: string;
  permission?: Permission | Permission[];
  /** A feature it needs besides its page's own. */
  feature?: keyof FeatureStates;
  words?: string;
}

const P = PERMISSIONS;
export const INSIDE: Inside[] = [
  // New things.
  {
    page: "/journal",
    to: "/journal/new",
    label: "New journal entry",
    permission: P.JOURNAL_CREATE,
    words: "add issue work log report",
  },
  {
    page: "/tasks",
    to: "/tasks/new",
    label: "New task",
    permission: [P.TASKS_CREATE, P.TASKS_CREATE_OWN],
    words: "add assign",
  },
  {
    page: "/memos",
    to: "/memos/new",
    label: "Write a memo",
    permission: P.MEMOS_ISSUE,
    words: "new add warning reminder letter",
  },
  {
    page: "/devices",
    to: "/devices/new",
    label: "New device",
    permission: P.DEVICES_CREATE,
    feature: "deviceEntry",
    words: "add asset",
  },
  {
    page: "/reports",
    to: "/reports/new",
    label: "New report",
    permission: P.REPORTS_MANAGE,
    words: "add view build",
  },
  {
    page: "/routines/manage",
    to: "/routines/manage/new",
    label: "New routine",
    permission: P.ROUTINES_MANAGE,
    words: "add",
  },
  {
    page: "/schedule/changes",
    to: "/schedule/changes/new",
    label: "Ask for a shift change",
    permission: P.SHIFTS_READ,
    words: "new swap",
  },
  {
    page: "/shifts",
    to: "/shifts/new",
    label: "New shift",
    permission: P.SHIFTS_MANAGE,
    words: "add",
  },
  {
    page: "/users",
    to: "/users/new",
    label: "New user",
    permission: P.USERS_CREATE,
    words: "add person invite",
  },
  {
    page: "/roles",
    to: "/roles/new",
    label: "New role",
    permission: P.ROLES_CREATE,
    words: "add permission",
  },
  {
    page: "/departments",
    to: "/departments/new",
    label: "New department",
    permission: P.DEPARTMENTS_CREATE,
    words: "add",
  },
  {
    page: "/designations",
    to: "/designations/new",
    label: "New designation",
    permission: P.DESIGNATIONS_CREATE,
    words: "add job title",
  },
  {
    page: "/end-users",
    to: "/end-users/new",
    label: "New end user",
    permission: P.END_USERS_CREATE,
    words: "add",
  },
  // Tabs.
  { page: "/memos", tab: "received", label: "Memos to me", words: "my warnings" },
  {
    page: "/memos",
    tab: "people",
    label: "People and notes",
    permission: P.MEMOS_ISSUE,
    words: "attention discipline irregularity note",
  },
  {
    page: "/memos",
    tab: "given",
    label: "Memos given",
    permission: P.MEMOS_ISSUE,
    words: "issued",
  },
  {
    page: "/memos",
    tab: "record",
    label: "Memo record",
    permission: P.MEMOS_ISSUE,
    words: "summary count discipline",
  },
  { page: "/memos", tab: "templates", label: "Memo templates", permission: P.MEMOS_TEMPLATES },
  { page: "/memos", tab: "setup", label: "Memo setup", permission: P.MEMOS_MANAGE },
  {
    page: "/print-log",
    tab: "sheet",
    label: "Printer counters",
    words: "print count daily sheet pages",
  },
  { page: "/print-log", tab: "trends", label: "Printing graphs", words: "print log trends charts" },
  { page: "/print-log", tab: "setup", label: "Print log setup", permission: P.PRINT_LOG_MANAGE },
  {
    page: "/storage-log",
    tab: "sheet",
    label: "Storage readings",
    words: "nas server volume daily sheet",
  },
  {
    page: "/storage-log",
    tab: "trends",
    label: "Storage graphs",
    words: "nas server trends forecast charts",
  },
  {
    page: "/storage-log",
    tab: "setup",
    label: "Storage log setup",
    permission: P.STORAGE_LOG_MANAGE,
  },
  { page: "/isp", tab: "links", label: "ISP links", words: "internet connection" },
  { page: "/isp", tab: "outages", label: "Internet outages", words: "isp down sr" },
  { page: "/isp", tab: "trends", label: "Internet graphs", words: "isp uptime trends charts" },
  {
    page: "/isp",
    tab: "setup",
    label: "Internet links setup",
    permission: P.ISP_MANAGE,
    words: "isp",
  },
  {
    page: "/device-sync",
    tab: "sync",
    label: "Run a Snipe-IT sync",
    words: "snipeit preview undo",
  },
  { page: "/device-sync", tab: "categories", label: "Snipe-IT categories" },
  { page: "/device-sync", tab: "matching", label: "Snipe-IT matching" },
  { page: "/device-sync", tab: "setup", label: "Snipe-IT setup" },
  { page: "/cartridges/setup", tab: "models", label: "Cartridge models" },
  { page: "/cartridges/setup", tab: "kinds", label: "Cartridge service kinds" },
  { page: "/cartridges/setup", tab: "consumables", label: "Cartridge consumables" },
  { page: "/journal-config", tab: "severities", label: "Severities" },
  { page: "/journal-config", tab: "statuses", label: "Statuses" },
  { page: "/journal-config", tab: "categories", label: "Journal categories" },
  { page: "/journal-config", tab: "device-types", label: "Device types" },
  { page: "/assets", tab: "tree", label: "Asset tree" },
  { page: "/assets", tab: "types", label: "Asset types" },
  { page: "/downtime", tab: "pending", label: "Still down" },
  { page: "/downtime", tab: "totals", label: "Downtime totals" },
  { page: "/logs", tab: "search", label: "Search the logs" },
  { page: "/logs", tab: "tail", label: "Live log" },
];

/** Everybody's own, behind the picture and the bell rather than in the menu. */
const YOURS: FinderItem[] = (
  [
    ["profile", "Your profile", "name picture avatar"],
    ["channels", "Your channels", "email whatsapp telegram mobile"],
    ["notifications", "What you are notified about", "alerts"],
    ["security", "Password and security", "two factor 2fa sessions change password"],
    ["preferences", "Your preferences", "theme dark light menu tables"],
  ] as const
).map(([tab, label, words]) => ({
  id: `/profile#${tab}`,
  label,
  where: "Your account",
  icon: User,
  words,
  target: { to: "/profile", tab },
}));

export interface FinderReader extends Pick<AuthContext, "permissions" | "isSuperadmin"> {
  modules: FeatureStates;
  queueAdmin: string;
}

/** The menu's own rule for what is switched off, for the menu and the finder alike. */
export const hiddenPages = ({
  modules,
  queueAdmin,
}: Pick<FinderReader, "modules" | "queueAdmin">) => [
  ...(queueAdmin === "off" ? ["/queues"] : []),
  ...hiddenNavFor(modules),
];

/** Every page and tab this person may open, in the order of the menu. */
export function finderPages(reader: FinderReader): FinderItem[] {
  const groups = visibleNavGroups(reader, hiddenPages(reader));
  return [
    ...groups.flatMap((group) =>
      group.items.flatMap((page): FinderItem[] => [
        {
          id: page.to,
          label: page.label,
          where: group.label,
          icon: page.icon,
          target: { to: page.to },
        },
        ...INSIDE.filter((entry) => entry.page === page.to)
          .filter(
            ({ permission, feature }) =>
              (!permission || [permission].flat().some((p) => can(reader, p))) &&
              (!feature || reader.modules[feature]),
          )
          .map((entry) => ({
            id: entry.to ?? `${entry.page}#${entry.tab}`,
            label: entry.label,
            where: `${group.label} › ${page.label}`,
            icon: entry.to ? Plus : page.icon,
            words: entry.words,
            target: { to: entry.to ?? entry.page, tab: entry.tab },
          })),
      ]),
    ),
    {
      id: "/notifications",
      label: "Notifications",
      where: "Your account",
      icon: User,
      words: "bell inbox alerts",
      target: { to: "/notifications" },
    },
    ...YOURS,
  ];
}

function settingsFor(query: string, reader: FinderReader): FinderItem[] {
  const hidden = hiddenPages(reader);
  return searchSettings(query, reader).flatMap((hit): FinderItem[] => {
    const { target } = hit;
    if ("section" in target) {
      if (!can(reader, PERMISSIONS.SETTINGS_READ)) return [];
      const to = { to: "/settings", tab: target.section, hash: target.anchor };
      return [{ ...hit, icon: Settings2, where: `Settings › ${hit.where}`, target: to }];
    }
    return hidden.includes(target.to) ? [] : [{ ...hit, icon: Settings2, target }];
  });
}

const MOST = 12;

/** What holds every word typed: pages before settings, and those named so before the rest. */
export function findPages(query: string, reader: FinderReader): FinderItem[] {
  const words = plain(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const rank = (label: string) => {
    if (label === words.join(" ")) return 0;
    if (label.startsWith(words[0]!)) return 1;
    return words.every((word) => label.includes(word)) ? 2 : 3;
  };
  const pages = finderPages(reader)
    .map((item) => ({ item, label: plain(item.label) }))
    .filter(({ item, label }) => {
      const all = `${label} ${plain(item.where)} ${plain(item.words ?? "")}`;
      const joined = all.replace(/ /g, "");
      return words.every((word) => all.includes(word) || joined.includes(word));
    })
    .sort((a, b) => rank(a.label) - rank(b.label))
    .map(({ item }) => item);
  // A setup screen is both a tab and a setting, and one line for it is enough.
  const seen = new Set<string>();
  return [...pages, ...settingsFor(query, reader)]
    .filter(({ target }) => {
      const key = JSON.stringify([target.to, target.tab ?? "", target.hash ?? ""]);
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, MOST);
}
