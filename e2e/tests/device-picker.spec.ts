// Author: Brijesh Dave <https://github.com/brijeshdave>
// Finding one device among many that sound alike, by something other than its name.
import { expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

test("a device is found by its asset ID, and shown with what tells it apart", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Active company").selectOption({ index: 1 });
  const name = unique("PRI");
  const tag = unique("RZ");

  await page.goto("/devices/new");
  await page.getByLabel(/^Name/).fill(name);
  await page.getByLabel(/^Asset ID/).fill(tag);
  await page.getByRole("button", { name: /^(Create|Save|Add)/ }).click();
  await expect(page).toHaveURL(/\/devices\/[0-9a-f-]{36}\/edit/);

  await page.goto("/journal/new");
  await page.getByPlaceholder(/Search by name, type/).fill(tag);
  const result = page.getByRole("button", { name: new RegExp(`${name}.*${tag}`) });
  await expect(result).toBeVisible();

  // It has no site, so choosing one leaves it out until every site is asked for.
  await page.getByLabel("Site", { exact: false }).first().selectOption({ index: 1 });
  await expect(page.getByText("No device there matches that.")).toBeVisible();
  await page.getByPlaceholder(/Search by name, type/).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/device-picker-site.png" });
  await page.getByRole("button", { name: /Search every site/ }).click();
  await result.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/device-picker.png" });
  await result.click();
  await expect(result).toBeDisabled();
});
