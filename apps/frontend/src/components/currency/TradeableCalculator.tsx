import { api } from "../../api/client.js";
import type { Currency } from "../../api/types.js";
import { tradeable } from "../../lib/currencies.js";
import { useRequest } from "../../lib/useRequest.js";
import { EmptyState } from "../shared/EmptyState.jsx";
import { Loadable } from "../shared/Loadable.jsx";
import { ExchangeCalculator } from "./ExchangeCalculator.jsx";

const PAIR = 2;

interface TradeableCalculatorProps {
  currencies: Currency[];
  initialFromId?: string;
}

export function TradeableCalculator({
  currencies,
  initialFromId,
}: TradeableCalculatorProps) {
  const bots = useRequest(() => api.listBots(), []);

  if (currencies.length < PAIR) {
    return (
      <EmptyState title="Not enough currencies to trade">
        <p>The calculator needs at least two active currencies.</p>
      </EmptyState>
    );
  }

  return (
    <Loadable state={bots.state} label="the calculator" onRetry={bots.reload}>
      {(listed) => (
        <ExchangeCalculator
          currencies={currencies.map((currency) => tradeable(currency, listed))}
          initialFromId={initialFromId}
        />
      )}
    </Loadable>
  );
}
