import { expect, test, type Page } from "@playwright/test";

import { choosePickerOption, openPage, waitForData } from "./support.js";

const COMMAND = "/swap <amount> <currency>";

function commandOf(page: Page, bot: string) {
  return page
    .getByRole("table", { name: "Exchange commands" })
    .getByRole("row", { name: bot })
    .getByRole("cell")
    .last();
}

const GUIDES = [
  { menuLabel: "User Guide", heading: "User guide", path: "/guide" },
  {
    menuLabel: "Developer Guide",
    heading: "Developer guide",
    path: "/developers",
  },
];

for (const { menuLabel, heading, path } of GUIDES) {
  test(`the footer and Resources both link to ${path}`, async ({ page }) => {
    await openPage(page, "/");
    await page.getByRole("button", { name: "Resources" }).click();

    await expect(
      page.getByRole("link", { name: menuLabel, exact: true }),
    ).toHaveAttribute("href", path);

    await page
      .getByRole("navigation", { name: "Site links" })
      .getByRole("link", { name: heading })
      .click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible();
  });
}

test("a command saved on the Bot owner page shows in the user guide", async ({
  page,
}) => {
  await openPage(page, "/owner");
  await choosePickerOption(page, "Bot", "Ticket bot");
  await page.getByLabel("Command", { exact: true }).fill(COMMAND);
  await page.getByRole("button", { name: "Save command" }).click();
  await expect(page.getByText(/^Exchange command saved/)).toBeVisible();

  await page
    .getByRole("navigation", { name: "Site links" })
    .getByRole("link", { name: "User guide" })
    .click();
  await waitForData(page);

  await expect(commandOf(page, "Ticket bot")).toHaveText(COMMAND);
  await expect(commandOf(page, "Rock bot")).toHaveText(/^Not listed yet/);
});

test("the payment question is one click from the exchange steps", async ({
  page,
}) => {
  await openPage(page, "/guide");
  await page.getByRole("link", { name: "What if it doesn't?" }).click();

  await expect(
    page.getByRole("heading", { name: "I did not receive my payment!" }),
  ).toBeInViewport();
});
