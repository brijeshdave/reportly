// Author: Brijesh Dave <https://github.com/brijeshdave>
// Reading a printer the way a person does: put it on the log, fill in two days, get one
// wrong, and see the pages in the graph and the report.
import { expect, test } from "@playwright/test";

import { createPerson, signInAs, unique } from "./helpers.js";

test("a printer's daily counters become pages", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();

  await page.goto("/settings/features");
  // The device's own counter panel comes with the cartridges.
  for (const feature of ["Print log", "Cartridges"]) {
    const toggle = page.getByRole("button", {
      name: new RegExp(`Switch ${feature} (on|off) for ${companyName}`),
    });
    await expect(toggle).toBeVisible();
    if (/ on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
    await expect(
      page.getByRole("button", { name: `Switch ${feature} off for ${companyName}` }),
    ).toBeVisible();
  }

  const name = unique("PRI");
  await page.goto("/devices/new");
  await page.getByLabel(/^Name/).fill(name);
  await page.getByLabel("Model").fill("HP LaserJet M1005");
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

  // Narrowed to this one by the filters, then set to what its display really says.
  await page.getByLabel("Search printers").fill(name);
  await expect(page.getByText(/^1 of 1 read/)).toBeVisible();
  await expect(page.getByRole("tabpanel").getByText(/HP LaserJet M1005/)).toBeVisible();
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(
    page.getByRole("dialog", { name: "Filters" }).getByText("Model", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/print-log-filters.png", fullPage: true });
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: `Set the counter of ${name}` }).click();
  await page.getByLabel(/Counter now/).fill("300");
  await page.getByLabel("Reason").fill("Wrong line read");
  await page.screenshot({ path: "test-results/print-log-set.png", fullPage: true });
  await page.getByRole("button", { name: "Set counter", exact: true }).click();
  await expect(page.getByText(/Counter set from 1,250 to 300 by/)).toBeVisible();
  await page.screenshot({ path: "test-results/print-log-was-set.png", fullPage: true });

  // The device's own page knows it has been read, and does not ask again.
  await page.goto("/devices");
  await page.getByRole("link", { name }).first().click();
  await expect(page.getByText(/Read today: 300/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Record another" })).toBeVisible();
  await page.getByText(/Read today: 300/).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/print-log-device.png", fullPage: true });
  await page.goto("/print-log");

  await page.getByRole("tab", { name: "Graphs" }).click();
  await expect(page.getByText("Busiest printers")).toBeVisible();
  await expect(page.getByText("Pages printed", { exact: true })).toBeVisible();
  await page.waitForTimeout(1200); // the lines draw themselves in
  await page.screenshot({ path: "test-results/print-log-graphs.png", fullPage: true });
});

test("missing counters go to the site manager, then the head of a department", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  await page.getByLabel("Active company").selectOption({ index: 1 });

  await page.goto("/print-log?tab=setup");
  await page.getByLabel("Remind people at").selectOption("11");
  await page.getByLabel("Then tell the site manager").selectOption("2");
  await page.getByLabel("Then tell the head of department").selectOption("3");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/department/i).first()).toBeVisible();
  await page.screenshot({ path: "test-results/print-log-times.png", fullPage: true });
  const department = page.getByLabel(/Head of which department/);
  await department.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Then tell the head of department")).toHaveValue("3");

  // One person looks after a site, named on the site itself.
  await page.goto("/companies");
  await page.getByRole("table").getByRole("link").first().click();
  await page.getByRole("tab", { name: /locations/i }).click();
  await page
    .getByRole("button", { name: /^Edit / })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Site managers")).toBeVisible();
  await page.screenshot({ path: "test-results/site-managers.png", fullPage: true });
});

test("a counter can be changed for a while, and is then locked", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByLabel("Active company").selectOption({ index: 1 });
  const name = unique("LOC");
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

  const who = unique("Reader");
  const username = who.toLowerCase().replace(/[^a-z0-9]/g, "");
  const reader = await createPerson(page, who, username, "Printer counter team");
  const theirs = await (
    await browser.newContext({ storageState: { cookies: [], origins: [] } })
  ).newPage();
  await signInAs(theirs, reader);
  await theirs.goto("/print-log");
  const counter = theirs.getByLabel(`Counter for ${name}`);
  await counter.fill("500");
  await theirs.getByRole("button", { name: "Save 1 counter" }).click();
  await expect(theirs.getByText("Saved.")).toBeVisible();
  await expect(theirs.getByText(/You can change it until/)).toBeVisible();
  await expect(counter).toBeEnabled();
  await theirs.screenshot({ path: "test-results/print-log-until.png", fullPage: true });

  await page.goto("/print-log?tab=setup");
  await page
    .getByLabel("A counter can be changed for")
    .selectOption({ label: "Not at all, once saved" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.screenshot({ path: "test-results/print-log-lock-setup.png", fullPage: true });

  await theirs.reload();
  await expect(theirs.getByText("Locked").first()).toBeVisible();
  await expect(counter).toBeDisabled();
  await theirs.screenshot({ path: "test-results/print-log-locked.png", fullPage: true });
  // Somebody who may correct readings still can.
  await page.getByRole("tab", { name: "Daily sheet" }).click();
  await expect(page.getByLabel(`Counter for ${name}`)).toBeEnabled();
  await theirs.context().close();
});
