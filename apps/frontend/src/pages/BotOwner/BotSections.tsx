import { useMemo } from "preact/hooks";
import { api } from "../../api/client.js";
import type { BotWithCurrencies } from "../../api/types.js";
import { BlockedUsers } from "../../components/blocking/BlockedUsers.jsx";
import { Panel } from "../../components/layout/Panel.jsx";
import { Loadable } from "../../components/shared/Loadable.jsx";
import { useRequest } from "../../lib/useRequest.js";
import { ApiToken } from "./ApiToken.jsx";
import { ExchangesSwitch } from "./ExchangesSwitch.jsx";
import { PendingWebhooks } from "./PendingWebhooks.jsx";
import { TestToken } from "./TestToken.jsx";
import { TestTransactions } from "./TestTransactions.jsx";
import { WebhookForm } from "./WebhookForm.jsx";

export function BotSections({ bot }: { bot: BotWithCurrencies }) {
  const settings = useRequest(() => api.getBotSettings(bot.id), [bot.id]);
  const currencyStatesInPending = bot.currencies
    .map(({ abbreviation, active }) => `${abbreviation}:${active}`)
    .join(" ");
  const pending = useRequest(
    () => api.listPendingTransactions(bot.id),
    [bot.id, currencyStatesInPending],
  );
  const blockList = useMemo(() => api.botBlocks(bot.id), [bot.id]);

  return (
    <>
      <Panel
        id="exchanges"
        level={3}
        title="Exchanges"
        description="Pausing stops new transactions into and out of every currency of this bot. Pending ones can still be settled."
      >
        <Loadable
          state={settings.state}
          label="the exchange state"
          onRetry={settings.reload}
        >
          {(loaded) => (
            <ExchangesSwitch
              botId={bot.id}
              initiallyPaused={loaded.exchangesPaused}
            />
          )}
        </Loadable>
      </Panel>
      <div class="page__columns">
        <Panel
          id="token"
          level={3}
          title="API token"
          description="The bot sends this with every request, for any of its currencies. Keep it secret."
        >
          <Loadable
            state={settings.state}
            label="the API token"
            onRetry={settings.reload}
          >
            {(loaded) => (
              <ApiToken botId={bot.id} hasToken={loaded.hasApiToken} />
            )}
          </Loadable>
        </Panel>
        <Panel
          id="test-token"
          level={3}
          title="Test token"
          description="Give it to a test copy of your bot. Its outgoing transactions are simulated and no coins move."
        >
          <Loadable
            state={settings.state}
            label="the test token"
            onRetry={settings.reload}
          >
            {(loaded) => (
              <TestToken botId={bot.id} hasToken={loaded.hasTestToken} />
            )}
          </Loadable>
        </Panel>
      </div>
      <Panel
        id="webhook"
        level={3}
        title="Webhook"
        description="Get a receipt the moment a transaction comes into any of this bot's currencies, or one it sent is settled or undone, instead of polling."
      >
        <Loadable
          state={settings.state}
          label="the webhook"
          onRetry={settings.reload}
        >
          {(loaded) => (
            <WebhookForm
              botId={bot.id}
              initialUrl={loaded.webhookUrl}
              hasSecret={loaded.hasWebhookSecret}
            />
          )}
        </Loadable>
      </Panel>
      <TestTransactions botId={bot.id} />
      <Panel
        id="pending"
        level={3}
        title="Pending transactions"
        description="Transactions into any of this bot's currencies that the bot hasn't marked Completed or Refunded yet. After 24 hours they are cancelled."
      >
        <Loadable
          state={pending.state}
          label="pending transactions"
          onRetry={pending.reload}
        >
          {(transactions) => <PendingWebhooks pending={transactions} />}
        </Loadable>
      </Panel>
      <Panel
        id="blocked"
        level={3}
        title="Blocked users"
        description={`Blocked users can't trade into or out of any currency ${bot.name} runs. Blocking cancels their Pending transactions with those currencies.`}
      >
        <BlockedUsers blockList={blockList} scope={`from ${bot.name}`} />
      </Panel>
    </>
  );
}
