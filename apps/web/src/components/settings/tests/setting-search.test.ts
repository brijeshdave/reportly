// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every setting must be findable by its own name, or the search hides what it was for.
import { ALL_SETTING_DEFS, describeSettingSchema } from "@reportly/shared";
import { describe, expect, it } from "vitest";

import { searchSettings } from "@/components/settings/setting-search.js";
import { SETTING_SECTIONS, settingTitle } from "@/components/settings/setting-titles.js";

const superadmin = { permissions: [], isSuperadmin: true };
const labels = (query: string, ctx = superadmin) => searchSettings(query, ctx).map((h) => h.label);

describe("searchSettings", () => {
  it("places every setting that has something to draw in exactly one section", () => {
    const placed = SETTING_SECTIONS.flatMap((s) => s.defs);
    expect(new Set(placed).size).toBe(placed.length);
    for (const def of ALL_SETTING_DEFS) {
      if (describeSettingSchema(def.schema).length > 0) expect(placed).toContain(def);
    }
  });

  it("finds every setting by its title and every field by its label", () => {
    for (const def of SETTING_SECTIONS.flatMap((s) => s.defs)) {
      expect(labels(settingTitle(def))).toContain(settingTitle(def));
      for (const field of describeSettingSchema(def.schema)) {
        if (field.key !== "enabled") expect(labels(field.label)).toContain(field.label);
      }
    }
  });

  it("knows other names, spacing, choices and kinds of notification", () => {
    expect(labels("2FA")).toContain("Two-factor sign-in");
    expect(labels("timezone")[0]).toBe("Time zone");
    expect(labels("dark mode")).toContain("Theme");
    expect(labels("answered memo")).toContain("Somebody answered your memo");
    expect(labels("zzz")).toEqual([]);
  });

  it("does not offer a screen the reader cannot open", () => {
    expect(labels("roles permissions")).toContain("Roles and permissions");
    const nobody = { permissions: [], isSuperadmin: false };
    expect(labels("roles permissions", nobody)).not.toContain("Roles and permissions");
  });
});
