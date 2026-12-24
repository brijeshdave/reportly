// Author: Brijesh Dave <https://github.com/brijeshdave>
// Writing a memo, reading it through, issuing it, and withdrawing it again.
import { expect, test } from "@playwright/test";

import { unique } from "./helpers.js";

test("a memo is drafted, issued and withdrawn", async ({ page }) => {
  test.setTimeout(60_000);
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

  const name = unique("Ravi");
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

  await page.goto("/memos");
  await page.getByRole("link", { name: "Write a memo" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Who is it for?")).toBeVisible();
  await page.getByRole("button", { name: "To", exact: true }).click();
  await page.getByLabel("Search options").fill(name);
  await page.getByRole("option", { name }).click();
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
});
