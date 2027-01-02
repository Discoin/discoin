import { expect, test } from "@playwright/test";

import { openPage } from "./support.js";

const OWN_TRADE_IDS = [
  "019a7c3e-5b21-7a4f-9c3d-2e81f0a9b6d4",
  "019a7bd4-07a9-7e15-b6c2-58f31d9a4e70",
  "019a7b88-0e4a-7d93-a2c7-6c19b8f4e035",
  "019a7a51-c7f2-7b08-9d5e-31a6f0c8e7b4",
];

test("my transactions lists only the user's own trades", async ({ page }) => {
  await openPage(page, "/transactions");
  const rows = page
    .getByRole("table", { name: "My transactions" })
    .locator("tbody tr");

  await expect(rows).toHaveCount(OWN_TRADE_IDS.length);

  for (const [index, id] of OWN_TRADE_IDS.entries()) {
    await expect(
      rows.nth(index).getByRole("link", { name: `Transaction ${id}` }),
    ).toBeVisible();
  }
});

test("a taken abbreviation is shown on the field", async ({ page }) => {
  await openPage(page, "/owner/currency");
  await page.getByLabel("Abbreviation", { exact: true }).fill("PBL");
  await page.getByRole("button", { name: "Save changes" }).click();

  await expect(
    page.getByLabel("Abbreviation", { exact: true }),
  ).toHaveAttribute("aria-invalid", "true");
  await expect(
    page
      .getByText("PBL is taken by another currency", { exact: false })
      .first(),
  ).toBeVisible();
});
