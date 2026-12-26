// Author: Brijesh Dave <https://github.com/brijeshdave>
// Writing a memo, reading it through, issuing it, and withdrawing it again.
import { type Page, expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

/** Memos on for the first company, and somebody new in it to write to. */
async function ready(page: Page, people: string[]) {
  await page.goto("/");
  const company = page.getByLabel("Active company");
  await company.selectOption({ index: 1 });
  const companyName = (await company.locator("option").nth(1).textContent())!.trim();
  const companyId = (await company.locator("option").nth(1).getAttribute("value"))!;
  await page.goto("/settings/features");
  const toggle = page.getByRole("button", {
    name: new RegExp(`Switch Memos (on|off) for ${companyName}`),
  });
  await expect(toggle).toBeVisible();
  if (/Memos on for/.test((await toggle.getAttribute("aria-label")) ?? "")) await toggle.click();
  await expect(
    page.getByRole("button", { name: `Switch Memos off for ${companyName}` }),
  ).toBeVisible();

  for (const name of people) {
    const made = await page.request.post("/api/v1/users", {
      data: {
        name,
        email: `${name.toLowerCase()}@reportly.test`,
        username: name.toLowerCase().replace(/[^a-z0-9]/g, ""),
        password: "Str0ng!Passw0rd-77",
      },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const { id } = await made.json();
    const joined = await page.request.put(`/api/v1/users/${id}/companies`, {
      data: { ids: [companyId] },
    });
    expect(joined.ok()).toBe(true);
  }
}

test("a memo is drafted, issued and withdrawn", async ({ page }) => {
  test.setTimeout(60_000);
  const name = unique("Ravi");
  await ready(page, [name]);

  await page.goto("/memos");
  await page.getByRole("link", { name: "Write a memo" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Who is it for?")).toBeVisible();
  await page.getByRole("button", { name: "To", exact: true }).click();
  await page.getByLabel("Search options").fill(name);
  await page.getByRole("option", { name }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel(/^About/).selectOption("Work not done");
  await page.getByLabel(/^Level/).selectOption("warning");
  await page.getByLabel(/^Subject/).fill("Weekly backup checks");
  await page
    .getByLabel(/^Memo/)
    .fill("The backup checks were not done for three weeks.\n\nPlease do them every Monday.");
  await page.getByLabel("Activity").check();
  await expect(page.getByText("Entries filed")).toBeVisible();
  await page.screenshot({ path: "test-results/memo-editor.png", fullPage: true });
  await page.getByRole("button", { name: "Save draft" }).click();

  await expect(page.getByRole("heading", { name: "Draft memo" })).toBeVisible();
  await page.getByRole("button", { name: "Issue memo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Issue memo" }).click();
  await expect(page.getByRole("heading", { name: /^Memo no\. \d+/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.screenshot({ path: "test-results/memo-issued.png", fullPage: true });
  await page.emulateMedia({ media: "print" });
  await page.screenshot({ path: "test-results/memo-print.png", fullPage: true });
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("button", { name: "Withdraw this memo" }).click();
  await page.getByLabel("Why is it withdrawn?").fill("Sent to the wrong person");
  await page.getByRole("button", { name: "Withdraw memo" }).click();
  await expect(page.getByText(/^Withdrawn on .*Sent to the wrong person/)).toBeVisible();

  await page.getByRole("link", { name: "← All memos" }).click();
  await page.getByRole("tab", { name: "Given" }).click();
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row.getByText("Withdrawn")).toBeVisible();
  await page.screenshot({ path: "test-results/memos-list.png", fullPage: true });

  await page.goto("/reports");
  await page.getByRole("button", { name: "Memos", exact: true }).click();
  await page.screenshot({ path: "test-results/memo-reports.png", fullPage: true });
  await page.getByRole("link", { name: "Run Memo register" }).click();
  await expect(page.getByText("Weekly backup checks").first()).toBeVisible();
  await page.screenshot({ path: "test-results/memo-register.png", fullPage: true });
});

test("notes lead to memos for two people from a template, and onto the record", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const names = [unique("Asha"), unique("Bina")];
  await ready(page, names);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const pick = async (label: string) => {
    await page.getByRole("button", { name: label, exact: true }).click();
    for (const name of names) {
      await page.getByLabel("Search options").fill(name);
      await page.getByRole("option", { name }).click();
    }
    await page.keyboard.press("Escape");
  };

  await page.goto("/memos?tab=people");
  await page.getByRole("button", { name: "Add a note" }).click();
  await pick("Who");
  await page.getByLabel(/^About/).selectOption("Instructions not followed");
  await page.getByLabel(/^What happened/).fill("Restarted the server in working hours");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByLabel(/^What happened/)).toBeHidden();
  await page.getByLabel("Search people").fill(names[0]!);
  await expect(
    page.getByRole("row").filter({ hasText: names[0]! }).getByRole("cell").nth(1),
  ).toHaveText("1");
  await page.getByLabel("Search people").fill("");
  await page.screenshot({ path: "test-results/memo-people.png", fullPage: true });

  await page.getByRole("link", { name: "Write a memo" }).click();
  await pick("To");
  await page
    .getByLabel("Start from a template")
    .selectOption({ label: "Instructions not followed" });
  for (const box of await page.getByLabel(/Restarted the server/).all()) await box.check();
  await page.screenshot({ path: "test-results/memo-editor-several.png", fullPage: true });
  await page.getByRole("button", { name: "Save 2 drafts" }).click();

  await expect(page.getByRole("heading", { name: "Memos written together" })).toBeVisible();
  await page.getByText("Instructions not followed", { exact: true }).first().click();
  await expect(page.getByText(`Dear ${names[0]},`)).toBeVisible();
  await page.screenshot({ path: "test-results/memo-batch.png", fullPage: true });
  await page.getByRole("button", { name: "Issue all 2" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Issue" }).click();
  await expect(page.getByText("2 memos issued.")).toBeVisible();
  await page.getByRole("link", { name: `Open the memo to ${names[0]}` }).click();
  await expect(page.getByText("What was noted")).toBeVisible();
  await page.screenshot({ path: "test-results/memo-issued-notes.png", fullPage: true });

  await page.goto("/memos?tab=people");
  await page.getByLabel("Search people").fill(names[0]!);
  await page.getByRole("link", { name: names[0]! }).click();
  await expect(page.getByText(/used in a memo/)).toBeVisible();
  await expect(page.getByText(/the usual level is final warning/)).toBeVisible();
  await page.screenshot({ path: "test-results/memo-person.png", fullPage: true });

  await page.goto("/memos?tab=record");
  await expect(page.getByRole("table", { name: "By person" }).getByText(names[0]!)).toBeVisible();
  await page.screenshot({ path: "test-results/memo-record.png", fullPage: true });
});

test("a template is added, and a ready-made one changed and put back", async ({ page }) => {
  test.setTimeout(60_000);
  await ready(page, []);
  await page.goto("/memos?tab=templates");
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.getByRole("button", { name: "New template" }).click();
  const name = unique("Phone use");
  await page.getByLabel(/^Template name/).fill(name);
  await page.getByLabel(/^About/).fill("Phone at work");
  await page.getByLabel(/^Subject/).fill("Phone at work");
  await page.getByLabel(/^Memo/).fill("Dear {nmae}");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Reportly cannot fill in {nmae}.")).toBeVisible();
  await page.screenshot({ path: "test-results/memo-template-editor.png", fullPage: true });
  await page.getByLabel(/^Memo/).fill("Dear {name}");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("group", { name })).toBeVisible();

  const conduct = page.getByRole("group", { name: "Conduct", exact: true });
  await conduct.getByRole("button", { name: "Switch off" }).click();
  await expect(conduct.getByText("Off", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/memo-templates.png", fullPage: true });
  await conduct.getByRole("button", { name: "Reset" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
  await expect(conduct.getByRole("button", { name: "Switch off" })).toBeVisible();
});
