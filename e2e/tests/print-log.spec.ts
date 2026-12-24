// Author: Brijesh Dave <https://github.com/brijeshdave>
// Reading a printer the way a person does: put it on the log, fill in two days, get one
// wrong, and see the pages in the graph and the report.
import { expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

test("a printer's daily counters become pages", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();

  await page.goto("/settings/features");
  const toggle = page.getByRole("button", {
    name: new RegExp(`Switch Print log (on|off) for ${companyName}`),
  });
  await expect(toggle).toBeVisible();
  if (/log on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
  await expect(
    page.getByRole("button", { name: `Switch Print log off for ${companyName}` }),
  ).toBeVisible();

  const name = unique("PRI");
  await page.goto("/devices/new");
  await page.getByLabel(/^Name/).fill(name);
  await page.getByRole("button", { name: /^(Create|Save|Add)/ }).click();
  await expect(page).toHaveURL(/\/devices\/[0-9a-f-]{36}\/edit/);

  await page.goto("/print-log?tab=setup");
  await page.getByRole("button", { name: "Device", exact: true }).click();
  await page.getByLabel("Search options").fill(name);
  await page.getByRole("option", { name }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add 1 chosen" }).click();
  await expect(page.getByText("1 added.")).toBeVisible();

  await page.getByRole("tab", { name: "Daily sheet" }).click();
  await page.getByRole("button", { name: "The day before" }).click();
  const counter = page.getByLabel(`Counter for ${name}`);
  await expect(page.getByRole("button", { name: "The day after" })).toBeEnabled();
  await counter.fill("1000");
  await page.getByRole("button", { name: "Save 1 counter" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.getByRole("button", { name: "The day after" }).click();
  await expect(page.getByText("1,000")).toBeVisible();
  await counter.fill("900");
  await page.getByRole("button", { name: "Save 1 counter" }).click();
  await expect(page.getByText(/Lower than the last reading of 1,000/)).toBeVisible();
  await page.screenshot({ path: "test-results/print-log-refused.png", fullPage: true });
  await counter.fill("1250");
  await page.getByRole("button", { name: "Save 1 counter" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByText("250", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/print-log-sheet.png", fullPage: true });

  await page.getByRole("tab", { name: "Graphs" }).click();
  await expect(page.getByText("Busiest printers")).toBeVisible();
  await expect(page.getByText("Pages printed", { exact: true })).toBeVisible();
  await page.waitForTimeout(1200); // the lines draw themselves in
  await page.screenshot({ path: "test-results/print-log-graphs.png", fullPage: true });
});
