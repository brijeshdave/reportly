// Author: Brijesh Dave <https://github.com/brijeshdave>
// Watching a volume the way a person does: add it, record it over its limit, and see
// it in the graphs.
import { expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

test("a volume is recorded daily and shows where it stands", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();

  await page.goto("/settings/features");
  const toggle = page.getByRole("button", {
    name: new RegExp(`Switch Storage log (on|off) for ${companyName}`),
  });
  await expect(toggle).toBeVisible();
  if (/log on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
  await expect(
    page.getByRole("button", { name: `Switch Storage log off for ${companyName}` }),
  ).toBeVisible();

  const name = unique("NAS");
  await page.goto("/devices/new");
  await page.getByLabel(/^Name/).fill(name);
  await page.getByRole("button", { name: /^(Create|Save|Add)/ }).click();
  await expect(page).toHaveURL(/\/devices\/[0-9a-f-]{36}\/edit/);

  await page.goto("/storage-log?tab=setup");
  await page.getByRole("button", { name: "Add a volume" }).click();
  await page.getByRole("button", { name: "Add volume" }).click();
  await expect(page.getByText("Choose a device.")).toBeVisible();
  await page.getByRole("button", { name: "Device", exact: true }).click();
  await page.getByLabel("Search options").fill(name);
  await page.getByRole("option", { name }).click();
  await page.getByLabel(/^Volume/).fill("Volume 1");
  await page.getByLabel(/^Size/).fill("10");
  await page.screenshot({ path: "test-results/storage-log-setup.png", fullPage: true });
  await page.getByRole("button", { name: "Add volume" }).click();
  await expect(page.getByText(`${name} Volume 1`)).toBeVisible();
  await expect(page.getByText(/^10 TB · warns at 80%/)).toBeVisible();

  await page.getByRole("tab", { name: "Daily sheet" }).click();
  const used = page.getByLabel(`Used on ${name} Volume 1, in TB`);
  await used.fill("11");
  await page.getByRole("button", { name: "Save 1 figure" }).click();
  await expect(page.getByText(/More than the volume's 10 TB/)).toBeVisible();
  await used.fill("8.5");
  await page.getByRole("button", { name: "Save 1 figure" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByText("85.0% · Warning")).toBeVisible();
  await page.screenshot({ path: "test-results/storage-log-sheet.png", fullPage: true });

  await page.getByRole("tab", { name: "Graphs" }).click();
  await expect(page.getByText("8.5 TB of 10 TB")).toBeVisible();
  await expect(page.getByText("Fullest volumes")).toBeVisible();
  await page.waitForTimeout(1200); // the lines draw themselves in
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/storage-log-graphs.png", fullPage: true });
});
