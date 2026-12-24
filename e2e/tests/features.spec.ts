// Author: Brijesh Dave <https://github.com/brijeshdave>
// Settings → Features: a switch flicked there changes the rest of the app at once.
import { expect, test } from "@playwright/test";

test("switching manual device entry off takes the buttons away, and on brings them back", async ({
  page,
}) => {
  // The switches are the active company's as far as the rest of the app goes.
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const name = (await company.locator("option").nth(1).textContent())!.trim();

  await page.goto("/settings/features");
  await expect(page.getByRole("heading", { name: "Features", exact: true })).toBeVisible();

  const off = page.getByRole("button", { name: `Switch Manual device entry off for ${name}` });
  const on = page.getByRole("button", { name: `Switch Manual device entry on for ${name}` });

  await off.click();
  await expect(on).toBeVisible();
  await page.screenshot({ path: "test-results/features-page.png" });

  await page.goto("/devices");
  await expect(page.getByRole("button", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New device" })).toHaveCount(0);

  // Put back, because every spec shares one stack.
  await page.goto("/settings/features");
  await on.click();
  await expect(off).toBeVisible();
  await page.goto("/devices");
  await expect(page.getByRole("button", { name: "New device" })).toBeVisible();
});
