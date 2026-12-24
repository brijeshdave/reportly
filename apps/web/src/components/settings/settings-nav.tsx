// Author: Brijesh Dave <https://github.com/brijeshdave>
// The Settings page's own menu: every section in a named group, and a search across the
// settings inside them. A row of tabs stopped fitting once there were more than a dozen.
import { PERMISSIONS } from "@reportly/shared";
import { Link } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useState } from "react";

import { usePermission } from "@/components/can.js";
import {
  SETTING_SECTIONS,
  matchingSettings,
  settingTitle,
} from "@/components/settings/setting-titles.js";
import { Input, Select } from "@/components/ui/form.js";
import { cn } from "@/lib/cn.js";

const GROUPS = [...new Set(SETTING_SECTIONS.map((s) => s.group))];

export function SettingsNav({
  active,
  onSelect,
}: {
  active: string;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const mayFeatures = usePermission(PERMISSIONS.FEATURES_MANAGE);
  const searching = query.trim() !== "";
  const found = SETTING_SECTIONS.map((section) => ({
    section,
    hits: searching ? matchingSettings(section, query) : [],
  })).filter(({ hits }) => !searching || hits.length > 0);

  return (
    <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label="Find a setting"
          placeholder="Find a setting"
          className="pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {/* Too long a list to scroll past on a phone, so it folds into one box there. */}
      <div className={cn("lg:hidden", searching && "hidden")}>
        <Select
          aria-label="Settings section"
          value={active}
          onChange={(e) => onSelect(e.target.value)}
        >
          {GROUPS.map((group) => (
            <optgroup key={group} label={group}>
              {SETTING_SECTIONS.filter((s) => s.group === group).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>

      <nav
        aria-label="Settings sections"
        className={cn("space-y-4", searching ? "block" : "hidden lg:block")}
      >
        {GROUPS.map((group) => {
          const mine = found.filter(({ section }) => section.group === group);
          if (mine.length === 0) return null;
          return (
            <div key={group}>
              <h2 className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {group}
              </h2>
              {mine.map(({ section, hits }) => {
                const selected = section.id === active;
                return (
                  <button
                    key={section.id}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => onSelect(section.id)}
                    className={cn(
                      "block w-full rounded-lg px-3 py-1.5 text-left text-sm transition-colors",
                      selected
                        ? "bg-primary/10 font-semibold text-primary"
                        : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {section.label}
                    {hits.length > 0 ? (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {hits.map(settingTitle).join(", ")}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          );
        })}
        {found.length === 0 ? (
          <p className="px-3 text-sm text-muted-foreground">No setting matches that.</p>
        ) : null}
      </nav>

      {searching ? null : (
        <div className="flex flex-col gap-1 border-t border-border px-3 pt-3 text-sm">
          {mayFeatures ? (
            <Link to="/settings/features" className="text-primary hover:underline">
              Features by company
            </Link>
          ) : null}
          <Link to="/settings/sso" className="text-primary hover:underline">
            Single sign-on
          </Link>
        </div>
      )}
    </div>
  );
}
