import { createApi } from "virtual:api-implementation";
import type {
  AdminBot,
  AdminCurrency,
  AdminLogEntry,
  AdminUser,
  BlockedUser,
  BlockLevel,
  BlockResult,
  BotChanges,
  BotDetails,
  BotSettings,
  BotWithCurrencies,
  Currency,
  CurrencyChanges,
  CurrencyDetails,
  CurrencySettings,
  CurrentUser,
  HistoryDays,
  ListedBot,
  NewCurrency,
  PendingTransaction,
  RemovalPreview,
  ReservePoint,
  ReverseRequest,
  SavedCurrency,
  SettledTestStatus,
  StartedWebhookTest,
  Transaction,
  TransactionDetail,
  WebhookTestProgress,
} from "./types.js";

export interface BlockListApi {
  level: BlockLevel;
  list(): Promise<BlockedUser[]>;
  block(
    userId: string,
    reason: string,
    reverse?: ReverseRequest,
  ): Promise<BlockResult>;
  previewBlock(
    userId: string,
    reason: string,
    reverse: ReverseRequest,
  ): Promise<Transaction[]>;
  unblock(userId: string): Promise<void>;
  unblockFromBot?(botId: string, userId: string): Promise<void>;
}

export interface DiscoinApi {
  listCurrencies(): Promise<Currency[]>;
  getCurrency(abbreviation: string): Promise<Currency>;
  listCurrencyTransactions(currencyId: string): Promise<Transaction[]>;
  getReserveHistory(
    currencyId: string,
    days: HistoryDays,
  ): Promise<ReservePoint[]>;
  listRecentTransactions(): Promise<Transaction[]>;
  getTransaction(transactionId: string): Promise<TransactionDetail>;
  getQuote(
    fromCurrencyId: string,
    toCurrencyId: string,
    amount: number,
  ): Promise<number>;
  listBots(): Promise<ListedBot[]>;

  getMe(): Promise<CurrentUser | null>;
  logout(): Promise<void>;
  listMyTransactions(): Promise<Transaction[]>;

  listOwnedBots(): Promise<BotWithCurrencies[]>;
  getBotSettings(botId: string): Promise<BotSettings>;
  getCurrencySettings(currencyId: string): Promise<CurrencySettings>;
  updateCurrencyDetails(
    currencyId: string,
    details: CurrencyDetails,
  ): Promise<Currency>;
  regenerateApiToken(botId: string): Promise<string>;
  regenerateTestToken(botId: string): Promise<string>;
  listTestTransactions(botId: string): Promise<Transaction[]>;
  settleTestTransaction(
    botId: string,
    transactionId: string,
    status: SettledTestStatus,
  ): Promise<Transaction>;
  generateWebhookSecret(botId: string): Promise<string>;
  setWebhookUrl(botId: string, url: string): Promise<void>;
  removeWebhookUrl(botId: string): Promise<void>;
  pauseExchanges(botId: string): Promise<void>;
  resumeExchanges(botId: string): Promise<void>;
  requireWholePayouts(botId: string): Promise<void>;
  allowDecimalPayouts(botId: string): Promise<void>;
  setExchangeCommand(botId: string, command: string): Promise<void>;
  removeExchangeCommand(botId: string): Promise<void>;
  startWebhookTest(botId: string): Promise<StartedWebhookTest>;
  getWebhookTest(botId: string, testId: string): Promise<WebhookTestProgress>;
  setDailyCap(currencyId: string, cap: number): Promise<void>;
  removeDailyCap(currencyId: string): Promise<void>;
  setDailyOutgoingCap(currencyId: string, cap: number): Promise<void>;
  removeDailyOutgoingCap(currencyId: string): Promise<void>;
  listPendingTransactions(botId: string): Promise<PendingTransaction[]>;
  resendWebhook(transactionId: string): Promise<void>;
  botBlocks(botId: string): BlockListApi;

  listAdminCurrencies(): Promise<AdminCurrency[]>;
  addCurrency(currency: NewCurrency): Promise<AdminCurrency>;
  updateCurrency(
    currencyId: string,
    changes: CurrencyChanges,
  ): Promise<SavedCurrency>;
  previewCurrencyRemoval(currencyId: string): Promise<RemovalPreview>;
  removeCurrency(currencyId: string): Promise<void>;
  listAdminBots(): Promise<AdminBot[]>;
  addBot(bot: BotDetails): Promise<AdminBot>;
  updateBot(botId: string, changes: BotChanges): Promise<AdminBot>;
  previewBotRemoval(botId: string): Promise<RemovalPreview>;
  removeBot(botId: string): Promise<void>;
  globalBlocks: BlockListApi;
  listAdmins(): Promise<AdminUser[]>;
  grantAdmin(userId: string): Promise<AdminUser>;
  removeAdmin(userId: string): Promise<void>;
  viewAsOwner(ownerId: string): Promise<void>;
  stopViewingAsOwner(): Promise<void>;
  listAdminLog(): Promise<AdminLogEntry[]>;
}

export const LOGIN_PATH = "/api/auth/discord/login";

export const api: DiscoinApi = createApi();
