// Author: Brijesh Dave <https://github.com/brijeshdave>
// The finder knows every page there is, and offers only those a person may open.
import { ALL_PERMISSIONS, FEATURE_IDS, type FeatureStates, PERMISSIONS } from "@reportly/shared";
import { describe, expect, it } from "vitest";

import { findPages, finderPages } from "@/components/page-finder/finder-items.js";

const all = Object.fromEntries(FEATURE_IDS.map((id) => [id, true])) as FeatureStates;
const admin = {
  permissions: [...ALL_PERMISSIONS],
  isSuperadmin: true,
  modules: all,
  queueAdmin: "manage",
};
const labels = (query: string, reader = admin) => findPages(query, reader).map((p) => p.label);

const source = import.meta.glob<string>("/src/routes/**/*.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("a new screen has to be in the finder", () => {
  // If this fails, you have added a page or a tab: add it to INSIDE in finder-items.ts.
  const routes = source["/src/routes/router.tsx"]!.split("createRoute({")
    .slice(1)
    .map((block) => ({
      path: /path: "([^"]+)"/.exec(block)?.[1] ?? "",
      tabs: /validateSearch: (tabSearch|logsSearch)/.test(block.split("\n});")[0]!),
    }))
    .filter(({ path }) => path !== "" && !path.includes("$"));
  /** Signed out, the front page, a refusal, and the developer's previews. */
  const NOT_PAGES =
    /^\/(login|register|forgot-password|reset-password|accept-invite|403|dev\/.*)?$/;
  const pages = finderPages(admin);

  it("has every page", () => {
    const known = new Set(pages.map((p) => p.target.to));
    const missing = routes.filter((r) => !NOT_PAGES.test(r.path) && !known.has(r.path));
    expect(routes.length).toBeGreaterThan(40);
    expect(missing.map((r) => r.path)).toEqual([]);
  });

  it("has every tab a link can open", () => {
    const FILES: Record<string, string> = {
      "/assets": "assets/assets-page",
      "/cartridges/setup": "parts/cartridge-setup",
      "/device-sync": "device-sync/device-sync-page",
      "/downtime": "downtime/downtime-page",
      "/isp": "isp/isp-page",
      "/journal-config": "journal-config/journal-config-page",
      "/logs": "logs/logs-page",
      "/memos": "memos/memos-page",
      "/print-log": "print-log/print-log-page",
      "/profile": "profile/profile-page",
      "/storage-log": "storage-log/storage-log-page",
    };
    // Settings are found one by one, by their own search. Reports' tabs only filter its list.
    const ELSEWHERE = ["/settings", "/reports"];
    const tabbed = routes.filter((r) => r.tabs && !ELSEWHERE.includes(r.path)).map((r) => r.path);
    expect(tabbed.sort()).toEqual(Object.keys(FILES).sort());
    const missing = Object.entries(FILES).flatMap(([to, file]) => {
      const tabs = [...source[`/src/routes/${file}.tsx`]!.matchAll(/\{ id: "([\w-]+)", label: /g)];
      expect(tabs.length, file).toBeGreaterThan(1);
      return tabs
        .map((m) => m[1]!)
        .filter((tab) => !pages.some((p) => p.target.to === to && p.target.tab === tab))
        .map((tab) => `${to}?tab=${tab}`);
    });
    expect(missing).toEqual([]);
  });
});

describe("finding", () => {
  it("puts the page named so first, and finds by other words too", () => {
    expect(labels("tasks")[0]).toBe("Tasks");
    expect(labels("dev")[0]).toBe("Devices");
    expect(labels("snipeit")).toContain("Snipe-IT matching");
    expect(labels("2fa")).toContain("Password and security");
    expect(labels("zzzz")).toEqual([]);
  });

  it("opens a single setting where it is, and lists a setup screen once", () => {
    expect(findPages("rows per page", admin)[0]?.target ?? {}).toMatchObject({ to: "/settings" });
    const setup = findPages("memo templates", admin).filter((p) => p.target.tab === "templates");
    expect(setup).toHaveLength(1);
  });

  it("offers nothing a person may not open, or their company has off", () => {
    const reader = {
      ...{ permissions: [PERMISSIONS.JOURNAL_READ], isSuperadmin: false },
      ...{ modules: { ...all, memos: false }, queueAdmin: "off" },
    };
    expect(labels("journal", reader)).toContain("Journal");
    expect(labels("new journal entry", reader)).toEqual([]);
    expect(labels("memo", reader)).toEqual([]);
    expect(labels("password rules", reader)).toEqual([]);
    expect(labels("memo", { ...admin, modules: { ...all, memos: false } })).not.toContain(
      "Memo setup",
    );
    // The switch that brings it back is still found.
    const noEntry = { ...admin, modules: { ...all, deviceEntry: false } };
    expect(labels("new device", noEntry)).not.toContain("New device");
  });
});
