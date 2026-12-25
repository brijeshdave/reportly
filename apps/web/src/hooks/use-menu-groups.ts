// Author: Brijesh Dave <https://github.com/brijeshdave>
// Which groups of the side menu are open.
//
// The one holding the current page always is: closing it would hide where you are. The
// rest follow the reader's setting: they close when you go to another page, or stay open
// until closed. Either way everybody starts from closed after signing in, so what is open
// is kept for this tab only and forgotten on the sign-in page.
import type { MenuGroupMode } from "@reportly/shared";
import { useEffect, useState } from "react";

const KEY = "reportly.nav.open";

function read(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((g) => typeof g === "string") : [];
  } catch {
    return []; // Blocked or corrupt: not worth a broken menu.
  }
}

/** The next person to sign in, or the same one, starts with a closed menu. */
export function forgetMenuGroups(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept either.
  }
}

export function useMenuGroups(
  /** Null while the setting is still being fetched. */
  mode: MenuGroupMode | null,
  /** The page the menu shows as current, and the group it is in. */
  activeTo: string | null,
  activeGroup: string | null,
) {
  const [opened, setOpened] = useState(read);

  useEffect(() => {
    if (mode === "auto_close") setOpened([]);
    // Been to, so open: it should not shut behind somebody who asked for that not to happen.
    else if (mode === "stay_open" && activeGroup)
      setOpened((now) => [...new Set([...now, activeGroup])]);
  }, [mode, activeTo, activeGroup]);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(opened));
    } catch {
      // Still works until the page is reloaded.
    }
  }, [opened]);

  return {
    isOpen: (group: string) => group === activeGroup || opened.includes(group),
    toggle: (group: string) => {
      if (group === activeGroup) return;
      setOpened((now) => {
        if (now.includes(group)) return now.filter((g) => g !== group);
        return mode === "stay_open" ? [...now, group] : [group];
      });
    },
  };
}
