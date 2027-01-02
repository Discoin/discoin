import { api } from "../../api/client.js";
import type { BotWithCurrencies } from "../../api/types.js";
import { Panel } from "../../components/layout/Panel.jsx";
import { Loadable } from "../../components/shared/Loadable.jsx";
import { useRequest } from "../../lib/useRequest.js";
import { ApiToken } from "./ApiToken.jsx";
import { ExchangeCommandForm } from "./ExchangeCommandForm.jsx";
import { ExchangesSwitch } from "./ExchangesSwitch.jsx";
import { TestToken } from "./TestToken.jsx";
import { WebhookForm } from "./WebhookForm.jsx";
import { WholePayoutsSwitch } from "./WholePayoutsSwitch.jsx";

export function BotSections({ bot }: { bot: BotWithCurrencies }) {
  const settings = useRequest(() => api.getBotSettings(bot.id), [bot.id]);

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
      <Panel
        id="whole-amounts"
        level={3}
        title="Whole amounts"
        description="When on, Discoin rounds every payout into this bot's currencies down. Your bot needs no change."
      >
        <Loadable
          state={settings.state}
          label="the whole amounts setting"
          onRetry={settings.reload}
        >
          {(loaded) => (
            <WholePayoutsSwitch
              botId={bot.id}
              initiallyWhole={loaded.wholePayouts}
            />
          )}
        </Loadable>
      </Panel>
      <Panel
        id="exchange-command"
        level={3}
        title="Exchange command"
        description="What users type in Discord to exchange with this bot. The user guide lists it for everyone."
      >
        <Loadable
          state={settings.state}
          label="the exchange command"
          onRetry={settings.reload}
        >
          {(loaded) => (
            <ExchangeCommandForm
              botId={bot.id}
              initialCommand={loaded.exchangeCommand}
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
    </>
  );
}
