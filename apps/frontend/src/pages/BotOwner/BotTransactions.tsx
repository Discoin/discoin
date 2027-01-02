import { api } from "../../api/client.js";
import type { BotWithCurrencies } from "../../api/types.js";
import { Panel } from "../../components/layout/Panel.jsx";
import { Loadable } from "../../components/shared/Loadable.jsx";
import { useRequest } from "../../lib/useRequest.js";
import { PendingWebhooks } from "./PendingWebhooks.jsx";
import { TestTransactions } from "./TestTransactions.jsx";

export function BotTransactions({ bot }: { bot: BotWithCurrencies }) {
  const currencyStatesInPending = bot.currencies
    .map(({ abbreviation, active }) => `${abbreviation}:${active}`)
    .join(" ");
  const pending = useRequest(
    () => api.listPendingTransactions(bot.id),
    [bot.id, currencyStatesInPending],
  );

  return (
    <>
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
      <TestTransactions botId={bot.id} />
    </>
  );
}
