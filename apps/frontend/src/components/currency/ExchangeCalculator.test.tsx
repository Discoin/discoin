import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, expect, test } from "vitest";

import type { TradeableCurrency } from "../../lib/currencies.js";
import { ExchangeCalculator } from "./ExchangeCalculator.jsx";

afterEach(cleanup);

function currency(abbreviation: string, reserve: number): TradeableCurrency {
  return {
    id: abbreviation,
    abbreviation,
    name: abbreviation,
    reserve,
    active: true,
    wholePayouts: false,
    change24h: 0,
    valueHistory: [],
  };
}

test("rates show at most 3 significant digits", () => {
  render(
    <ExchangeCalculator
      currencies={[currency("OAT", 1_000_000), currency("GEM", 123_456)]}
    />,
  );

  expect(screen.getByText("1 OAT = 0.123 GEM")).toBeTruthy();
  expect(screen.getByText(/This amount gets/).textContent).toContain(
    "0.123 GEM per OAT",
  );
});

test("says the payout is rounded down only when they receive whole amounts", () => {
  const gems = { ...currency("GEM", 100_000), wholePayouts: true };
  render(
    <ExchangeCalculator currencies={[currency("OAT", 1_000_000), gems]} />,
  );
  const note = /GEM only pays out whole amounts/;

  expect(screen.getByText(note)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Swap currencies" }));
  expect(screen.queryByText(note)).toBeNull();
});
