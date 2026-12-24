// Author: Brijesh Dave <https://github.com/brijeshdave>
// Taking a month's figures out of the management pack, and the choice being remembered.
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

test("the pack's figures download as chosen", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();
  await page.goto("/settings/features");
  const toggle = page.getByRole("button", {
    name: new RegExp(`Switch Management pack data (on|off) for ${companyName}`),
  });
  await expect(toggle).toBeVisible();
  if (/data on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
  await expect(
    page.getByRole("button", { name: `Switch Management pack data off for ${companyName}` }),
  ).toBeVisible();

  await page.goto("/insights");
  await page.getByRole("link", { name: "Management pack" }).click();
  await page.getByRole("button", { name: "Data", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Export the figures" });
  await drawer.getByLabel("Stoppages").uncheck();
  await page.screenshot({ path: "test-results/pack-data.png", fullPage: true });
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    drawer.getByRole("button", { name: /^Download \d+ parts/ }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/^management-pack-\d{4}-\d{2}\.json$/);
  const data = JSON.parse(readFileSync(await file.path(), "utf8"));
  const names = data.headline.map((h: { name: string }) => h.name);
  expect(names).toContain("Issues raised");
  expect(names).not.toContain("Stoppages");

  await expect(drawer.getByRole("button", { name: /^Download/ })).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await expect(drawer.getByLabel("Stoppages")).not.toBeChecked();
});
