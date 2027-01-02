import { Fragment } from "preact";
import { api } from "../../api/client.js";
import type { ListedBot } from "../../api/types.js";
import { Loadable } from "../../components/shared/Loadable.jsx";
import { TableFrame } from "../../components/shared/TableFrame.jsx";
import { currencyPath } from "../../lib/currencyPath.js";
import { useRequest } from "../../lib/useRequest.js";

const CAPTION = "Exchange commands";

function CurrencyLinks({ bot }: { bot: ListedBot }) {
  return (
    <>
      {bot.currencies.map(({ abbreviation, name }, index) => (
        <Fragment key={abbreviation}>
          {index > 0 && ", "}
          <a href={currencyPath(abbreviation)}>
            {abbreviation} ({name})
          </a>
        </Fragment>
      ))}
    </>
  );
}

function CommandTable({ bots }: { bots: ListedBot[] }) {
  return (
    <TableFrame label={CAPTION}>
      <table class="data-table">
        <caption class="visually-hidden">{CAPTION}</caption>
        <thead>
          <tr>
            <th scope="col">Bot</th>
            <th scope="col">Currency</th>
            <th scope="col">Command</th>
          </tr>
        </thead>
        <tbody>
          {bots.map((bot) => (
            <tr key={bot.id}>
              <td>{bot.name}</td>
              <td>
                <CurrencyLinks bot={bot} />
              </td>
              <td>
                {bot.exchangeCommand === null ? (
                  "Not listed yet. Ask the bot's developer."
                ) : (
                  <code>{bot.exchangeCommand}</code>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

export function ExchangeCommands() {
  const bots = useRequest(() => api.listBots(), []);

  return (
    <Loadable
      state={bots.state}
      label="the exchange commands"
      onRetry={bots.reload}
      empty={{
        when: (list) => list.length === 0,
        title: "No bots yet",
        body: <p>Bots show up here once they have an active currency.</p>,
      }}
    >
      {(list) => <CommandTable bots={list} />}
    </Loadable>
  );
}
