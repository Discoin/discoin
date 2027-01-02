import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/preact";
import { LocationProvider } from "preact-iso";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import type { BlockListApi } from "../../api/client.js";
import { ApiError } from "../../api/errors.js";
import type {
  BotWithCurrencies,
  Currency,
  CurrentUser,
  PendingTransaction,
} from "../../api/types.js";
import { SessionProvider } from "../../components/session/SessionProvider.jsx";
import { BotOwner } from "./index.jsx";

const api = vi.hoisted(() => ({
  getMe: vi.fn(),
  listOwnedBots: vi.fn(),
  getBotSettings: vi.fn(),
  getCurrencySettings: vi.fn(),
  listPendingTransactions: vi.fn(),
  botBlocks: vi.fn(),
  updateCurrencyDetails: vi.fn(),
  setDailyCap: vi.fn(),
  setDailyOutgoingCap: vi.fn(),
  regenerateApiToken: vi.fn(),
  regenerateTestToken: vi.fn(),
  listTestTransactions: vi.fn(),
  settleTestTransaction: vi.fn(),
  generateWebhookSecret: vi.fn(),
  startWebhookTest: vi.fn(),
  pauseExchanges: vi.fn(),
  resumeExchanges: vi.fn(),
  setExchangeCommand: vi.fn(),
  removeExchangeCommand: vi.fn(),
  requireWholePayouts: vi.fn(),
  allowDecimalPayouts: vi.fn(),
  listBlocks: vi.fn(),
}));

vi.mock("../../api/client.js", () => ({
  LOGIN_PATH: "/api/auth/discord/login",
  api,
}));

const USER: CurrentUser = {
  userId: "412358906715234305",
  username: "coinkeeper",
  avatarUrl: "https://cdn.discordapp.com/embed/avatars/1.png",
  defaultAvatarUrl: "https://cdn.discordapp.com/embed/avatars/1.png",
  isAdmin: false,
  viewedByAdmin: false,
  ownedBots: [],
};

function currencyOf(abbreviation: string, name: string): Currency {
  return {
    id: abbreviation.toLowerCase(),
    abbreviation,
    name,
    reserve: 1_000_000,
    active: true,
    change24h: 0,
    valueHistory: [1, 1],
  };
}

const OATS = currencyOf("OAT", "Oats");
const SCRAP = currencyOf("SCR", "Scrap");
const RETIRED = { ...currencyOf("OLD", "Old coins"), active: false };
const TICKETS = currencyOf("TKT", "Tickets");
const HARVEST: BotWithCurrencies = {
  id: "harvest",
  name: "Harvest bot",
  currencies: [SCRAP, OATS, RETIRED],
};
const TICKET: BotWithCurrencies = {
  id: "ticket",
  name: "Ticket bot",
  currencies: [TICKETS],
};
const NEW_HOOK = "https://new.example.com/hook";
const SCRAP_OPTION = /^SCR\s?Scrap$/;

function pendingInto(id: string, into: Currency): PendingTransaction {
  return {
    id,
    fromCurrencyId: "gem",
    toCurrencyId: into.id,
    fromCurrency: { abbreviation: "GEM", name: "Gems", removed: false },
    toCurrency: {
      abbreviation: into.abbreviation,
      name: into.name,
      removed: false,
    },
    amount: 10,
    payout: 5,
    status: "Pending",
    submittedAt: "2026-11-12T22:41:09Z",
    handledAt: null,
    userId: "530917284650193847",
  };
}

const PENDING: Record<string, PendingTransaction[]> = {
  harvest: [
    pendingInto("019a7c3e-0000-7000-8000-00000000a001", OATS),
    pendingInto("019a7c3e-0000-7000-8000-00000000a002", SCRAP),
  ],
  ticket: [pendingInto("019a7c3e-0000-7000-8000-00000000b001", TICKETS)],
};

function blockListOf(botId: string): BlockListApi {
  return {
    level: "bot",
    list: () => api.listBlocks(botId),
    block: vi.fn(),
    previewBlock: vi.fn(),
    unblock: vi.fn(),
  };
}

function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

beforeAll(() => {
  // These tests cover state shared by all sections, and only one section is visible at a time.
  configure({ defaultHidden: true });
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  api.getMe.mockResolvedValue(USER);
  api.listOwnedBots.mockResolvedValue([HARVEST, TICKET]);
  api.getBotSettings.mockImplementation((botId: string) =>
    Promise.resolve({
      hasApiToken: true,
      hasTestToken: false,
      hasWebhookSecret: true,
      webhookUrl: `https://${botId}.example.com/hook`,
      exchangesPaused: false,
      wholePayouts: false,
      exchangeCommand: null,
    }),
  );
  api.getCurrencySettings.mockImplementation((currencyId: string) =>
    Promise.resolve({
      dailyCap: currencyId === "oat" ? 5000 : null,
      dailyOutgoingCap: currencyId === "oat" ? 2500 : null,
    }),
  );
  api.listPendingTransactions.mockImplementation((botId: string) =>
    Promise.resolve(PENDING[botId]),
  );
  api.listBlocks.mockResolvedValue([]);
  api.regenerateApiToken.mockResolvedValue("dsc_newtoken");
  api.regenerateTestToken.mockResolvedValue("dsc_test_newtoken");
  api.listTestTransactions.mockResolvedValue([]);
  api.generateWebhookSecret.mockResolvedValue("whsec_newsecret");
  api.botBlocks.mockImplementation(blockListOf);
  api.updateCurrencyDetails.mockImplementation(
    (currencyId: string, details: { name: string; abbreviation: string }) =>
      Promise.resolve({
        ...currencyOf("OAT", "Oats"),
        id: currencyId,
        ...details,
      }),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function waitForSections() {
  await waitFor(() => expect(screen.queryByText(/^Loading/)).toBeNull());
}

function renderOwnerPage() {
  history.replaceState(null, "", "/owner");
  render(
    <LocationProvider>
      <SessionProvider>
        <BotOwner />
      </SessionProvider>
    </LocationProvider>,
  );
}

function openSection(name: string) {
  fireEvent.click(screen.getByRole("link", { name }));
}

async function renderPage() {
  renderOwnerPage();
  await screen.findByRole("heading", { level: 2, name: /^Bot/ });
  await waitForSections();
}

function picker(name: string) {
  return screen.getByRole("combobox", { name });
}

function choose(pickerName: string, option: string | RegExp) {
  fireEvent.click(picker(pickerName));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

function group(name: RegExp) {
  return screen.getByRole("region", { name });
}

function webhookField() {
  return screen.getByLabelText<HTMLInputElement>("Receipt webhook URL");
}

function typeInto(field: HTMLInputElement, value: string) {
  fireEvent.input(field, { target: { value } });
}

function requestCount(fn: { mock: { calls: unknown[][] } }, id: string) {
  return fn.mock.calls.filter(([calledWith]) => calledWith === id).length;
}

function botRequestCounts(botId: string) {
  return [
    requestCount(api.getBotSettings, botId),
    requestCount(api.listPendingTransactions, botId),
    requestCount(api.listBlocks, botId),
  ];
}

test("the first bot and its first active currency by abbreviation load first", async () => {
  await renderPage();

  expect(picker("Bot").textContent).toBe("Harvest bot");
  expect(within(picker("Currency")).getByText("OAT")).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Currency name").value).toBe(
    "Oats",
  );
});

test("an inactive currency isn't listed", async () => {
  await renderPage();
  fireEvent.click(picker("Currency"));

  expect(
    screen.getAllByRole("option").map((option) => option.textContent),
  ).toEqual(["OATOats", "SCRScrap"]);
});

test("the bot's pending list covers all its currencies with a currency column", async () => {
  await renderPage();
  const table = screen.getByRole("table", { name: "Pending transactions" });
  const headers = within(table)
    .getAllByRole("columnheader")
    .map((header) => header.textContent);
  const currencies = within(table)
    .getAllByRole("row")
    .slice(1)
    .map(
      (row) => within(row).getAllByRole("cell")[headers.indexOf("Currency")],
    );

  expect(currencies.map((cell) => cell.textContent)).toEqual(["OAT", "SCR"]);
});

test("switching currency changes only the currency group", async () => {
  await renderPage();
  const countsBefore = botRequestCounts("harvest");
  typeInto(webhookField(), NEW_HOOK);

  choose("Currency", SCRAP_OPTION);
  await waitForSections();

  expect(screen.getByLabelText<HTMLInputElement>("Currency name").value).toBe(
    "Scrap",
  );
  expect(webhookField().value).toBe(NEW_HOOK);
  expect(botRequestCounts("harvest")).toEqual(countsBefore);
  expect(api.getCurrencySettings).toHaveBeenLastCalledWith("scr");
});

test("switching currency keeps an open block form and its input", async () => {
  await renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Block a user" }));
  const userId = screen.getByLabelText<HTMLInputElement>("Discord user ID");
  typeInto(userId, "700000000000000001");

  choose("Currency", SCRAP_OPTION);
  await waitForSections();

  expect(
    screen.getByRole("dialog", { name: "Block a user from Harvest bot" }),
  ).toBeTruthy();
  expect(userId.value).toBe("700000000000000001");
  expect(requestCount(api.listBlocks, "harvest")).toBe(1);
});

test("switching bot changes the bot group and picks that bot's first currency", async () => {
  await renderPage();

  choose("Bot", "Ticket bot");
  await waitForSections();

  expect(webhookField().value).toBe("https://ticket.example.com/hook");
  expect(screen.queryByRole("combobox", { name: "Currency" })).toBeNull();
  expect(
    screen.getByRole("heading", { level: 2, name: "Currency: TKT (Tickets)" }),
  ).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>("Currency name").value).toBe(
    "Tickets",
  );
  expect(
    screen.getByRole("heading", { name: "Blocked users" }).closest("section")
      ?.textContent,
  ).toContain("any currency Ticket bot runs");
});

test("each section shows its own loading state for the new selection only", async () => {
  await renderPage();
  api.getCurrencySettings.mockReturnValue(never());

  choose("Currency", SCRAP_OPTION);

  expect(
    await screen.findByText("Loading the incoming daily cap"),
  ).toBeTruthy();
  expect(screen.queryByText("Loading the webhook")).toBeNull();
  expect(screen.queryByLabelText("Incoming daily cap per user")).toBeNull();
});

test("a failed section shows its error with a retry, never defaults", async () => {
  await renderPage();
  api.getBotSettings.mockRejectedValueOnce(new Error("Discoin is down."));

  choose("Bot", "Ticket bot");

  expect(await screen.findByText("Couldn't load the webhook")).toBeTruthy();
  expect(screen.getByText("Couldn't load the API token")).toBeTruthy();
  expect(screen.queryByLabelText("Receipt webhook URL")).toBeNull();

  fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
  await waitForSections();

  expect(webhookField().value).toBe("https://ticket.example.com/hook");
});

test.each([
  { form: "bot", field: () => webhookField(), listed: "Webhook URL" },
  {
    form: "currency",
    field: () =>
      screen.getByLabelText<HTMLInputElement>("Incoming daily cap per user"),
    listed: "Incoming daily cap",
  },
  {
    form: "outgoing cap",
    field: () =>
      screen.getByLabelText<HTMLInputElement>("Outgoing daily cap per user"),
    listed: "Outgoing daily cap",
  },
])(
  "an unsaved $form form asks before a bot switch and names what it discards",
  async ({ field, listed }) => {
    await renderPage();
    typeInto(field(), "250");

    choose("Bot", "Ticket bot");
    const dialog = screen.getByRole("dialog", {
      name: "Discard unsaved changes?",
    });

    expect(within(dialog).getByText(listed)).toBeTruthy();
    expect(
      within(dialog).getByText("Switching to Ticket bot discards them."),
    ).toBeTruthy();
  },
);

test("an unsaved currency form asks before a currency switch", async () => {
  await renderPage();
  openSection("Currency config");
  typeInto(screen.getByLabelText("Currency name"), "Rolled oats");
  picker("Currency").focus();

  choose("Currency", SCRAP_OPTION);
  fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));

  expect(screen.getByLabelText<HTMLInputElement>("Currency name").value).toBe(
    "Rolled oats",
  );
  expect(document.activeElement).toBe(picker("Currency"));
});

test("a form of a bot switched to counts as unsaved like the first", async () => {
  await renderPage();
  choose("Bot", "Ticket bot");
  await waitForSections();
  typeInto(webhookField(), NEW_HOOK);

  choose("Bot", "Harvest bot");

  expect(
    within(screen.getByRole("dialog")).getByText("Webhook URL"),
  ).toBeTruthy();
});

async function renameOats() {
  typeInto(screen.getByLabelText("Currency name"), "Rolled oats");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await within(picker("Currency")).findByText("Rolled oats");
}

test("a saved form no longer counts as unsaved", async () => {
  await renderPage();
  await renameOats();

  choose("Bot", "Ticket bot");

  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a rename updates the picker without announcing a currency change", async () => {
  await renderPage();
  await renameOats();

  fireEvent.click(picker("Currency"));

  expect(
    screen.getByRole("option", { name: /^OAT\s?Rolled oats$/, selected: true }),
  ).toBeTruthy();
  const pickerStatus = within(
    picker("Currency").closest(".picker") as HTMLElement,
  ).getByRole("status");
  expect(pickerStatus.textContent).toBe("");
});

function inactiveRefusal(currency: Currency): ApiError {
  return new ApiError(
    400,
    `${currency.abbreviation} is inactive, so its settings can't be changed until a Discoin admin reactivates it.`,
    "currencyId",
  );
}

async function renameFindingItDeactivated(currency: Currency) {
  api.updateCurrencyDetails.mockRejectedValueOnce(inactiveRefusal(currency));
  typeInto(screen.getByLabelText("Currency name"), "Renamed");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByText(`${currency.abbreviation} is inactive`);
}

test("a currency deactivated while selected stays selected with a message", async () => {
  await renderPage();
  openSection("Currency config");
  typeInto(webhookField(), NEW_HOOK);

  await renameFindingItDeactivated(OATS);

  expect(screen.queryByLabelText("Currency name")).toBeNull();
  expect(screen.queryByLabelText("Incoming daily cap per user")).toBeNull();
  expect(group(/^Currency/).textContent).toContain(
    "stay hidden here until an admin reactivates it",
  );
  expect(within(picker("Currency")).getByText("Inactive")).toBeTruthy();
  expect(webhookField().value).toBe(NEW_HOOK);
  expect(api.listOwnedBots).toHaveBeenCalledTimes(1);
  expect(document.activeElement?.textContent).toContain("OAT is inactive");
});

test("a daily cap refused because the currency became inactive shows the inactive message", async () => {
  await renderPage();
  openSection("Currency config");
  api.setDailyCap.mockRejectedValueOnce(inactiveRefusal(OATS));

  typeInto(screen.getByLabelText("Incoming daily cap per user"), "250");
  fireEvent.click(
    screen.getByRole("button", { name: "Save incoming daily cap" }),
  );

  expect(await screen.findByText("OAT is inactive")).toBeTruthy();
  expect(document.activeElement?.textContent).toContain("OAT is inactive");
  expect(within(picker("Currency")).getByText("Inactive")).toBeTruthy();
  expect(screen.queryByLabelText("Incoming daily cap per user")).toBeNull();
});

test("saving the outgoing daily cap leaves the incoming one alone", async () => {
  await renderPage();

  typeInto(screen.getByLabelText("Outgoing daily cap per user"), "250");
  fireEvent.click(
    screen.getByRole("button", { name: "Save outgoing daily cap" }),
  );

  await waitFor(() =>
    expect(api.setDailyOutgoingCap).toHaveBeenCalledWith("oat", 250),
  );
  expect(api.setDailyCap).not.toHaveBeenCalled();
});

test("a new abbreviation or a deactivation reloads the pending list", async () => {
  await renderPage();
  typeInto(screen.getByLabelText("Abbreviation"), "ROAT");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await within(picker("Currency")).findByText("ROAT");
  await waitForSections();
  const afterRename = requestCount(api.listPendingTransactions, "harvest");

  await renameFindingItDeactivated({ ...OATS, abbreviation: "ROAT" });
  await waitForSections();

  expect(afterRename).toBe(2);
  expect(requestCount(api.listPendingTransactions, "harvest")).toBe(3);
});

test("a save that was refused frees the pickers and keeps the form unsaved", async () => {
  await renderPage();
  api.updateCurrencyDetails.mockRejectedValueOnce(
    new ApiError(409, "That name is taken.", "name"),
  );

  startRename("Rolled oats");

  expect(await screen.findAllByText("That name is taken.")).not.toHaveLength(0);
  expect(picker("Bot").hasAttribute("aria-disabled")).toBe(false);
  choose("Bot", "Ticket bot");
  expect(
    within(screen.getByRole("dialog")).getByText("Name and abbreviation"),
  ).toBeTruthy();
});

test("a bot's only currency deactivated while selected shows the message", async () => {
  api.listOwnedBots.mockResolvedValue([TICKET]);
  await renderPage();

  await renameFindingItDeactivated(TICKETS);

  expect(screen.queryByRole("combobox")).toBeNull();
  expect(
    screen.getByRole("heading", {
      level: 2,
      name: "Currency: TKT (Tickets), inactive",
    }),
  ).toBeTruthy();
  expect(screen.getByRole("heading", { name: "API token" })).toBeTruthy();
});

function pendingSave() {
  let finish: (saved: Currency) => void = () => undefined;
  api.updateCurrencyDetails.mockImplementationOnce(
    () =>
      new Promise<Currency>((resolve) => {
        finish = resolve;
      }),
  );

  return { finish: (saved: Currency) => finish(saved) };
}

function startRename(name: string) {
  typeInto(screen.getByLabelText("Currency name"), name);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
}

test("the pickers say they're busy and don't switch while a save is sent", async () => {
  await renderPage();
  const save = pendingSave();
  startRename("Rolled oats");

  await waitFor(() =>
    expect(picker("Bot").getAttribute("aria-disabled")).toBe("true"),
  );
  expect(picker("Currency").getAttribute("aria-disabled")).toBe("true");
  expect(
    document.getElementById(
      picker("Bot").getAttribute("aria-describedby") ?? "",
    )?.textContent,
  ).toBe("Saving your changes. You can switch once the save finishes.");
  fireEvent.click(picker("Bot"));
  expect(screen.queryByRole("listbox")).toBeNull();

  save.finish({ ...OATS, name: "Rolled oats" });
  await within(picker("Currency")).findByText("Rolled oats");

  expect(picker("Bot").hasAttribute("aria-disabled")).toBe(false);
  choose("Bot", "Ticket bot");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(picker("Bot").textContent).toBe("Ticket bot");
});

async function regenerate(secret: string, confirmLabel: string) {
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(`^Regenerate\\s?${secret}$`),
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: confirmLabel }));
  await screen.findAllByText("Copy it now. Discoin only shows it once.");
}

test.each([
  ["API token", "Regenerate token", "I've copied the token"],
  ["Webhook secret", "Regenerate secret", "I've copied the secret"],
])(
  "a shown %s asks before a bot switch until it's dismissed",
  async (secret, confirmLabel, dismissLabel) => {
    await renderPage();
    await regenerate(secret, confirmLabel);

    choose("Currency", SCRAP_OPTION);
    expect(screen.queryByRole("dialog")).toBeNull();

    choose("Bot", "Ticket bot");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(secret)).toBeTruthy();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );

    fireEvent.click(screen.getByRole("button", { name: dismissLabel }));
    choose("Bot", "Ticket bot");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(picker("Bot").textContent).toBe("Ticket bot");
  },
);

test("creating the test token shows it once and leaves the API token alone", async () => {
  await renderPage();

  fireEvent.click(screen.getByRole("button", { name: "Create test token" }));
  fireEvent.click(
    await screen.findByRole("button", { name: /^Show\s?Test token$/ }),
  );

  expect(screen.getByText("dsc_test_newtoken")).toBeTruthy();
  expect(api.regenerateTestToken).toHaveBeenCalledWith("harvest");
  expect(api.regenerateApiToken).not.toHaveBeenCalled();
});

const TEST_ID = "019a7c3e-0000-7000-8000-00000000c001";

function testTransactionsTable() {
  return screen.findByRole("table", { name: "Test transactions" });
}

test.each([
  { button: "Complete", status: "Completed" },
  { button: "Refund", status: "Refunded" },
  { button: "Cancel", status: "Cancelled" },
])(
  "$button settles a test transaction and updates its row",
  async ({ button, status }) => {
    const sent = pendingInto(TEST_ID, TICKETS);
    api.listTestTransactions.mockResolvedValue([sent]);
    api.settleTestTransaction.mockResolvedValue({
      ...sent,
      status,
      handledAt: "2026-11-12T22:45:00Z",
    });
    await renderPage();
    openSection("Transactions");
    const table = await testTransactionsTable();

    fireEvent.click(
      within(table).getByRole("button", {
        name: new RegExp(`^${button}\\s?test transaction 00c001$`),
      }),
    );

    expect(await within(table).findByText(status)).toBeTruthy();
    expect(within(table).queryByRole("button")).toBeNull();
    expect(within(table).queryByRole("link")).toBeNull();
    expect(api.settleTestTransaction).toHaveBeenCalledWith(
      "harvest",
      TEST_ID,
      status,
    );
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Test transactions" }),
    );
  },
);

test("Refresh shows a test transaction sent after the page loaded", async () => {
  await renderPage();
  expect(screen.getByText("No test transactions yet")).toBeTruthy();
  api.listTestTransactions.mockResolvedValue([pendingInto(TEST_ID, TICKETS)]);

  fireEvent.click(
    screen.getByRole("button", { name: /^Refresh\s?test transactions$/ }),
  );

  expect(
    within(await testTransactionsTable()).getByText("00c001"),
  ).toBeTruthy();
});

test("one bot shows its name where the bot picker would be", async () => {
  api.listOwnedBots.mockResolvedValue([HARVEST]);
  await renderPage();

  expect(screen.queryByRole("combobox", { name: "Bot" })).toBeNull();
  expect(
    screen.getByText("Harvest bot", { selector: ".owner-bot-name" }),
  ).toBeTruthy();
  expect(picker("Currency")).toBeTruthy();
});

test("one bot with one currency shows no picker row and names both", async () => {
  api.listOwnedBots.mockResolvedValue([TICKET]);
  await renderPage();

  expect(screen.queryByRole("combobox")).toBeNull();
  expect(document.querySelector(".owner-pickers")).toBeNull();
  expect(
    screen.getByText("Ticket bot", { selector: ".owner-bot-name" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("heading", { level: 2, name: "Currency: TKT (Tickets)" }),
  ).toBeTruthy();
});

test("one section shows at a time, and a section keeps what was typed in it", async () => {
  await renderPage();
  const visible = () =>
    screen
      .getAllByRole("heading", { level: 2, hidden: false })
      .map((heading) => heading.textContent);
  typeInto(webhookField(), NEW_HOOK);
  const atFirst = visible();

  openSection("Transactions");
  const afterTransactions = visible();
  openSection("Bot config");

  expect([atFirst, afterTransactions, visible()]).toEqual([
    ["Bot config"],
    ["Transactions"],
    ["Bot config"],
  ]);
  expect(webhookField().value).toBe(NEW_HOOK);
  expect(botRequestCounts("harvest")).toEqual([1, 1, 1]);
});

test("an owner with no bots sees the empty state", async () => {
  api.listOwnedBots.mockResolvedValue([]);
  renderOwnerPage();

  expect(await screen.findByText("You don't own a bot yet")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
});

test("a bot with no currency keeps its bot sections and says so", async () => {
  api.listOwnedBots.mockResolvedValue([
    HARVEST,
    { id: "empty", name: "Empty bot", currencies: [] },
  ]);
  api.listPendingTransactions.mockResolvedValue([]);
  await renderPage();
  openSection("Currency config");

  choose("Bot", "Empty bot");
  await waitForSections();

  expect(screen.queryByRole("combobox", { name: "Currency" })).toBeNull();
  expect(group(/^Currency/).textContent).toContain(
    "This bot has no currency yet",
  );
  expect(webhookField().value).toBe("https://empty.example.com/hook");
});

test("a bot whose currencies are all inactive says so", async () => {
  api.listOwnedBots.mockResolvedValue([
    { id: "dormant", name: "Dormant bot", currencies: [RETIRED] },
  ]);
  api.listPendingTransactions.mockResolvedValue([]);
  await renderPage();
  openSection("Currency config");

  expect(group(/^Currency/).textContent).toContain(
    "Every currency of this bot is inactive",
  );
  expect(screen.queryByLabelText("Currency name")).toBeNull();
  expect(screen.getByRole("heading", { name: "API token" })).toBeTruthy();
});

test.each([
  {
    name: "a saved webhook URL",
    webhookUrl: "https://harvest.example.com/hook",
    button: /^Test\s?webhook$/,
  },
  {
    name: "no webhook URL",
    webhookUrl: null,
    button: /^Test\s?event feed$/,
  },
])(
  "Test with $name starts a test for the picked bot and says it is sending",
  async ({ webhookUrl, button }) => {
    api.getBotSettings.mockResolvedValue({
      hasApiToken: true,
      hasTestToken: false,
      hasWebhookSecret: true,
      webhookUrl,
      exchangesPaused: false,
      wholePayouts: false,
      exchangeCommand: null,
    });
    api.startWebhookTest.mockReturnValue(never());
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: button }));

    expect(
      (await screen.findByText("Sending the test.")).getAttribute("role"),
    ).toBe("status");
    expect(api.startWebhookTest).toHaveBeenCalledWith("harvest");
  },
);

test("pausing and resuming exchanges changes the state text and the button", async () => {
  api.pauseExchanges.mockResolvedValue(undefined);
  api.resumeExchanges.mockResolvedValue(undefined);
  await renderPage();
  const panel = within(group(/^Exchanges$/));
  const runningAtFirst = panel.queryByText("Exchanges are running.");

  fireEvent.click(panel.getByRole("button", { name: "Pause exchanges" }));
  const pausedText = await panel.findByText("Exchanges are paused.");
  fireEvent.click(
    await panel.findByRole("button", { name: "Resume exchanges" }),
  );
  const resumedText = await panel.findByText("Exchanges are running.");

  expect([runningAtFirst, pausedText, resumedText]).not.toContain(null);
  expect(panel.getByRole("button", { name: "Pause exchanges" })).toBeTruthy();
  expect(api.pauseExchanges.mock.calls).toEqual([["harvest"]]);
  expect(api.resumeExchanges.mock.calls).toEqual([["harvest"]]);
});

test("the exchange command can be saved and then removed", async () => {
  api.setExchangeCommand.mockResolvedValue(undefined);
  api.removeExchangeCommand.mockResolvedValue(undefined);
  await renderPage();
  const panel = within(group(/^Exchange command$/));
  const field = panel.getByLabelText<HTMLInputElement>("Command");
  const removable = panel.queryByRole("button", { name: "Remove command" });

  typeInto(field, "!exchange <amount> <currency>");
  fireEvent.click(panel.getByRole("button", { name: "Save command" }));
  fireEvent.click(await panel.findByRole("button", { name: "Remove command" }));
  await waitFor(() => expect(field.value).toBe(""));

  expect(removable).toBeNull();
  expect(api.setExchangeCommand.mock.calls).toEqual([
    ["harvest", "!exchange <amount> <currency>"],
  ]);
  expect(api.removeExchangeCommand.mock.calls).toEqual([["harvest"]]);
});

function wholeAmountsSwitch() {
  return screen.getByRole<HTMLInputElement>("switch", {
    name: "Only pay out whole amounts",
  });
}

test("the whole amounts switch saves each way for the picked bot", async () => {
  api.requireWholePayouts.mockResolvedValue(undefined);
  api.allowDecimalPayouts.mockResolvedValue(undefined);
  await renderPage();
  const before = wholeAmountsSwitch().checked;

  fireEvent.click(wholeAmountsSwitch());
  await waitFor(() => expect(wholeAmountsSwitch().checked).toBe(true));
  fireEvent.click(wholeAmountsSwitch());
  await waitFor(() => expect(wholeAmountsSwitch().checked).toBe(false));

  expect(before).toBe(false);
  expect(api.requireWholePayouts.mock.calls).toEqual([["harvest"]]);
  expect(api.allowDecimalPayouts.mock.calls).toEqual([["harvest"]]);
});

test("the whole amounts switch goes back when saving fails", async () => {
  api.requireWholePayouts.mockRejectedValue(
    new ApiError(403, "You don't own that bot."),
  );
  await renderPage();

  fireEvent.click(wholeAmountsSwitch());

  expect(await screen.findByText("You don't own that bot.")).toBeTruthy();
  expect(wholeAmountsSwitch().checked).toBe(false);
});

test("the webhook field says a URL switches the event feed off", async () => {
  await renderPage();

  expect(
    screen.getByText(
      /With a webhook URL, events are sent to it and the event feed is switched off\.$/,
    ),
  ).toBeTruthy();
});
