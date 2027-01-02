import type { Currency, ListedBot } from "../api/types.js";

export interface TradeableCurrency extends Currency {
  wholePayouts: boolean;
}

export function tradeable(
  currency: Currency,
  bots: ListedBot[],
): TradeableCurrency {
  const wholePayouts = bots.some(
    (bot) =>
      bot.wholePayouts &&
      bot.currencies.some(
        ({ abbreviation }) => abbreviation === currency.abbreviation,
      ),
  );

  return { ...currency, wholePayouts };
}

export function findCurrency<T extends Currency>(
  currencies: T[],
  id: string,
): T {
  const currency = currencies.find((candidate) => candidate.id === id);
  if (currency === undefined) {
    throw new Error(`Unknown currency "${id}"`);
  }

  return currency;
}
