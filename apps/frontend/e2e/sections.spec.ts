import { expect, test } from "@playwright/test";

import { choosePickerOption, openPage, openSection } from "./support.js";

const MAIN_SECTIONS = [
  { page: "Bot owner", path: "/owner/transactions", section: "Transactions" },
  { page: "Admin", path: "/admin/logs", section: "Logs" },
];

for (const { page: name, path, section } of MAIN_SECTIONS) {
  test(`${path} opens from its link and marks both navs`, async ({ page }) => {
    await openPage(page, path);

    await expect(
      page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name, exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page
        .getByRole("navigation", { name: `${name} sections` })
        .locator('[aria-current="page"]'),
    ).toHaveText([section]);
  });
}

test("the chosen bot stays chosen in every section and after going back", async ({
  page,
}) => {
  await openPage(page, "/owner");
  await choosePickerOption(page, "Bot", "Ticket bot");

  await openSection(page, "Blacklist");
  await expect(page.getByText(/any currency Ticket bot runs/)).toBeVisible();

  await openSection(page, "Currency config");
  await expect(
    page.getByRole("heading", { name: "Currency: TKT (Tickets)" }),
  ).toBeVisible();

  await page.goBack();
  await expect(page.getByText(/any currency Ticket bot runs/)).toBeVisible();
});
