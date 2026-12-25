// Author: Brijesh Dave <https://github.com/brijeshdave>
// Navigation is permission-gated: the sidebar only offers what can() allows, and a
// guarded route bounces anyone without a session. The superadmin sees everything,
// so this checks each section is reachable; and a signed-out visit to a guarded
// route redirects to login rather than rendering it.
import { expect, test } from "@playwright/test";

import { openNavGroup } from "./helpers.js";

// The group each link sits in. The sidebar folds, and starts folded, so a link in
// a shut group is not in the DOM at all — which is exactly what a person hits, and
// therefore what this has to walk through rather than around.
const SECTIONS = [
  { group: "Organisation", link: "Companies", heading: /companies/i, path: /\/companies/ },
  { group: "People & access", link: "Users", heading: /users/i, path: /\/users/ },
  { group: "People & access", link: "Groups", heading: /groups/i, path: /\/groups/ },
  { group: "People & access", link: "Roles", heading: /roles/i, path: /\/roles/ },
  { group: "System", link: "Settings", heading: /settings/i, path: /\/settings/ },
  { group: "System", link: "Logs", heading: /logs/i, path: /\/logs/ },
  { group: "System", link: "Audit", heading: /audit/i, path: /\/audit/ },
];

test("the superadmin can open every gated section from the sidebar", async ({ page }) => {
  await page.goto("/");
  for (const section of SECTIONS) {
    await openNavGroup(page, section.group);
    await page.getByRole("link", { name: section.link, exact: true }).click();
    await expect(page).toHaveURL(section.path);
    await expect(page.getByRole("heading", { name: section.heading }).first()).toBeVisible();
  }
});

test("menu groups close by themselves, or stay open when asked to", async ({ page }) => {
  const group = (name: string) =>
    page.getByLabel("Main").getByRole("button", { name, exact: true });
  const open = (name: string, yes: boolean) =>
    expect(group(name)).toHaveAttribute("aria-expanded", String(yes));
  await page.goto("/tasks");
  await open("Work", true);
  await group("System").click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await open("System", true);
  await open("Work", false);

  await page.goto("/profile?tab=preferences");
  await page.getByLabel("Other groups").selectOption("stay_open");
  await expect(page.getByLabel("Other groups")).toBeEnabled();
  await page.screenshot({ path: "test-results/menu-setting.png", fullPage: true });
  await group("System").click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await group("Work").click();
  await page.getByRole("link", { name: "Tasks", exact: true }).click();
  await expect(page).toHaveURL(/tasks/);
  await open("System", true);
  await page.reload();
  await open("System", true);
  await page.screenshot({ path: "test-results/menu-open.png" });

  await page.goto("/profile?tab=preferences");
  await page.getByLabel("Other groups").selectOption("auto_close");
  await open("System", false);
});

test("Ctrl+K finds a page, a tab and a setting, and goes there", async ({ page }) => {
  await page.goto("/tasks");
  await expect(page.getByRole("button", { name: "Find a page" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const finder = page.getByRole("dialog", { name: "Find a page" });
  const box = finder.getByRole("combobox");
  await expect(box).toBeFocused();
  await page.screenshot({ path: "test-results/finder-open.png" });
  await box.fill("devices");
  await expect(finder.getByRole("option").first()).toContainText("Devices");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/devices$/);
  await expect(finder).toBeHidden();

  // From the top bar with the mouse, to a tab.
  await page.getByRole("button", { name: "Find a page" }).click();
  await box.fill("security");
  await page.screenshot({ path: "test-results/finder-typed.png" });
  await finder.getByRole("option", { name: /Password and security/ }).click();
  await expect(page).toHaveURL(/\/profile\?tab=security/);

  await page.keyboard.press("Control+k");
  await expect(finder.getByText("Recent")).toBeVisible();
  await box.fill("rows per page");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings\?tab=ui#setting-ui-tableDefaults/);
  await expect(page.locator("#setting-ui-tableDefaults")).toBeInViewport();
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(finder).toBeHidden();
});

test.describe("without a session", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("a guarded route redirects to login instead of rendering", async ({ page }) => {
    await page.goto("/users");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  });
});
