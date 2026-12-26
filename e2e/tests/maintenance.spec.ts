// Author: Brijesh Dave <https://github.com/brijeshdave>
// Closing the app: a person at work is sent to the maintenance page without touching
// anything, the superadmin works on under a banner, and it opens again by itself.
import { expect, test } from "@playwright/test";

import { createPerson, signInAs, unique } from "./helpers.js";

test("maintenance closes the app to others and says why", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByLabel("Active company").selectOption({ index: 1 });
  const who = unique("Worker");
  const person = await createPerson(
    page,
    who,
    who.toLowerCase().replace(/[^a-z0-9]/g, ""),
    "Printer counter team",
  );
  const theirs = await (
    await browser.newContext({ storageState: { cookies: [], origins: [] } })
  ).newPage();
  await signInAs(theirs, person);

  await page.goto("/settings/maintenance");
  try {
    await page.getByLabel("Message").fill("Moving to the new server.");
    await page.getByRole("button", { name: "Start maintenance" }).click();
    await expect(page.getByText(/Maintenance starts in/)).toBeVisible();
    await theirs.reload();
    await expect(theirs.getByText(/Maintenance starts in/)).toBeVisible();
    await theirs.screenshot({ path: "test-results/maintenance-warning.png" });

    await page.getByRole("button", { name: "Start now" }).click();
    await expect(page.getByText("Maintenance mode is on.")).toBeVisible();
    await page.screenshot({ path: "test-results/maintenance-admin.png" });
    // Nothing is pressed on their side.
    await expect(theirs.getByRole("heading", { name: "Closed for maintenance" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(theirs.getByText("Moving to the new server.")).toBeVisible();
    await theirs.screenshot({ path: "test-results/maintenance-page.png" });

    const stranger = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const login = await stranger.newPage();
    await login.goto("/login");
    await expect(login.getByText(/^Closed for maintenance\./)).toBeVisible();
    await login.screenshot({ path: "test-results/maintenance-login.png" });
    await stranger.close();

    await page.getByRole("button", { name: "End maintenance" }).click();
    await expect(page.getByText("Maintenance mode is on.")).toBeHidden();
    await expect(theirs.getByLabel("Active company")).toBeVisible({ timeout: 20_000 });
  } finally {
    // The other tests of this run use the same server.
    await page.request.delete("/api/v1/maintenance");
  }
});
