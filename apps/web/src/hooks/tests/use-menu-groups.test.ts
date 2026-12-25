// Author: Brijesh Dave <https://github.com/brijeshdave>
// Which menu groups are open: closing by themselves, staying open, and after sign-in.
import type { MenuGroupMode } from "@reportly/shared";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";

import { forgetMenuGroups, useMenuGroups } from "@/hooks/use-menu-groups.js";

const GROUPS = ["Work", "Assets", "System"];
type Props = { mode: MenuGroupMode | null; to: string; group: string | null };
const start = (initialProps: Props) => {
  const hook = renderHook(({ mode, to, group }: Props) => useMenuGroups(mode, to, group), {
    initialProps,
  });
  return {
    ...hook,
    open: () => GROUPS.filter((g) => hook.result.current.isOpen(g)),
    toggle: (group: string) => act(() => hook.result.current.toggle(group)),
  };
};
beforeEach(() => sessionStorage.clear());

it("closes the others by itself", () => {
  const menu = start({ mode: "auto_close", to: "/tasks", group: "Work" });
  expect(menu.open()).toEqual(["Work"]);
  menu.toggle("Assets");
  menu.toggle("System");
  expect(menu.open()).toEqual(["Work", "System"]);
  // Another page of the same group is still somewhere else.
  menu.rerender({ mode: "auto_close", to: "/journal", group: "Work" });
  expect(menu.open()).toEqual(["Work"]);
  menu.toggle("Assets");
  menu.rerender({ mode: "auto_close", to: "/devices", group: "Assets" });
  expect(menu.open()).toEqual(["Assets"]);
});

it("leaves them open when asked to, over a reload, until closed", () => {
  const props: Props = { mode: "stay_open", to: "/tasks", group: "Work" };
  const menu = start(props);
  menu.toggle("Assets");
  menu.rerender({ ...props, to: "/devices", group: "Assets" });
  expect(menu.open()).toEqual(["Work", "Assets"]);
  menu.unmount();
  // The setting arrives after the menu is drawn, and must not cost what was open.
  const again = start({ mode: null, to: "/settings", group: "System" });
  again.rerender({ mode: "stay_open", to: "/settings", group: "System" });
  expect(again.open()).toEqual(GROUPS);
  again.toggle("Work");
  expect(again.open()).toEqual(["Assets", "System"]);
});

it("starts closed after signing in, whichever is chosen", () => {
  const menu = start({ mode: "stay_open", to: "/tasks", group: "Work" });
  menu.toggle("Assets");
  menu.unmount();
  forgetMenuGroups();
  expect(start({ mode: "stay_open", to: "/settings", group: "System" }).open()).toEqual(["System"]);
});
