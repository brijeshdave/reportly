// Author: Brijesh Dave <https://github.com/brijeshdave>
// Two admin surfaces that a unit test can't really cover: a settings change that
// has to round-trip to the server and survive a reload, and the log viewer's live
// tail, which only means anything against a running pipeline producing lines.
import { expect, test } from "@playwright/test";

test("a settings change is saved and survives a reload", async ({ page }) => {
  // The logging sinks are three plain booleans — the least fiddly setting to flip.
  await page.goto("/settings?tab=logging");
  const sinks = page.getByRole("heading", { name: "Where logs are written" }).locator("xpath=..");
  const fileSink = page.getByLabel(/^file$/i);

  const wasChecked = await fileSink.isChecked();
  await fileSink.setChecked(!wasChecked);
  await sinks.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/saved\. applies immediately/i)).toBeVisible();

  // The real test is that it persisted: reload and read it back from the server.
  await page.reload();
  await page.goto("/settings?tab=logging");
  await expect(page.getByLabel(/^file$/i)).toBeChecked({ checked: !wasChecked });

  // Put it back so the suite leaves no trace.
  await page.getByLabel(/^file$/i).setChecked(wasChecked);
  await sinks.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/saved\. applies immediately/i)).toBeVisible();
});

test("the log viewer's live tail streams new lines", async ({ page }) => {
  await page.goto("/logs");
  await page.getByRole("tab", { name: /live tail/i }).click();

  // The tail polls; serving requests writes log lines, so it is never truly idle.
  // Generate a little traffic and expect the count to climb off zero.
  await expect(page.getByText(/Live · every \d+s/i)).toBeVisible();
  await page.goto("/users");
  await page.goto("/companies");
  await page.goto("/logs");
  await page.getByRole("tab", { name: /live tail/i }).click();

  await expect(page.getByText(/· [1-9]\d* lines/i)).toBeVisible({ timeout: 20_000 });
});

test("a setting is found by searching, without knowing where it lives", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Time zone" }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/settings-page.png" });
  await page.getByLabel("Find a setting").fill("zzz");
  await expect(page.getByText("No setting matches that.")).toBeVisible();
  // One field deep inside a setting, by a word people use for it.
  await page.getByLabel("Find a setting").fill("2fa grace");
  await page.screenshot({ path: "test-results/settings-search.png" });
  await page.getByRole("button", { name: /^Grace days/ }).click();
  await expect(page).toHaveURL(/tab=auth/);
  await expect(page.locator("#setting-auth-twoFactor")).toBeInViewport();
  await page.screenshot({ path: "test-results/settings-found.png" });
  // One that is not on this page at all.
  await page.getByLabel("Find a setting").fill("site manager");
  await page.getByRole("link", { name: /Printer counter reminders/ }).click();
  await expect(page).toHaveURL(/print-log/);
  await page.goto("/settings?tab=notifications");
  await expect(page.getByRole("heading", { name: "Delivery" })).toBeVisible();
  // Nothing may scroll sideways, on a desk or on a phone.
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByLabel("Settings section", { exact: true }).selectOption({ label: "Backups" });
  await expect(page).toHaveURL(/tab=backups/);
  await page.screenshot({ path: "test-results/settings-phone.png" });
});
