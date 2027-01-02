import { useMemo } from "preact/hooks";
import { api } from "../../api/client.js";
import type { BotWithCurrencies } from "../../api/types.js";
import { BlockedUsers } from "../../components/blocking/BlockedUsers.jsx";
import { Panel } from "../../components/layout/Panel.jsx";

export function BotBlacklist({ bot }: { bot: BotWithCurrencies }) {
  const blockList = useMemo(() => api.botBlocks(bot.id), [bot.id]);

  return (
    <Panel
      id="blocked"
      level={3}
      title="Blocked users"
      description={`Blocked users can't trade into or out of any currency ${bot.name} runs. Blocking cancels their Pending transactions with those currencies.`}
    >
      <BlockedUsers blockList={blockList} scope={`from ${bot.name}`} />
    </Panel>
  );
}
