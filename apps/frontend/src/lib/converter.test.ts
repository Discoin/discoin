import { describe, expect, test } from "vitest";

import { convert, parseAmount, type ConverterInput } from "./converter.js";
import type { TradeableCurrency } from "./currencies.js";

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

const OAT = currency("OAT", 1_000_000);
const GEM = currency("GEM", 100_000);

function input(edited: ConverterInput["edited"], text: string): ConverterInput {
  return { from: OAT, to: GEM, edited, text };
}

describe("parseAmount", () => {
  test("accepts grouped numbers", () => {
    expect(parseAmount("1,000.50")).toBe(1000.5);
  });

  test("rejects text with trailing junk", () => {
    expect(parseAmount("12abc")).toBeNaN();
  });
});

describe("convert", () => {
  test("fills what they receive from what you send", () => {
    const result = convert(input("send", "1000"));

    expect(result.sendText).toBe("1000");
    expect(result.receiveText).toBe("99.90");
    expect(result.error).toBeUndefined();
  });

  test("fills what you send from what they receive", () => {
    const result = convert(input("receive", "99.90"));

    expect(result.sendText).toBe("1,000.00");
    expect(result.receiveText).toBe("99.90");
  });

  test("leaves the other side empty while the edited side is empty", () => {
    const result = convert(input("receive", ""));

    expect(result.sendText).toBe("");
    expect(result.error).toBeUndefined();
  });

  test("flags text that isn't a number on the side being edited", () => {
    const result = convert(input("send", "abc"));

    expect(result.error).toEqual({
      side: "send",
      message: "Enter a number, like 1000 or 12.50.",
    });
    expect(result.receiveText).toBe("");
  });

  test("flags more than 2 decimals, like the API", () => {
    const result = convert(input("send", "1.005"));

    expect(result.error?.message).toBe("Use at most 2 decimals, like 12.50.");
  });

  test("accepts exactly 2 decimals", () => {
    expect(convert(input("send", "0.29")).error).toBeUndefined();
  });

  test("flags a payout the target reserve can't cover", () => {
    const result = convert(input("receive", "100000"));

    expect(result.error).toEqual({
      side: "receive",
      message: "Enter less than 100,000.00 GEM, which is all Discoin holds.",
    });
    expect(result.sendText).toBe("");
  });

  test("flags an amount above the sending limit", () => {
    const result = convert(input("send", "2000000000"));

    expect(result.error?.message).toBe(
      "You can send at most 1,000,000,000.00 OAT at once.",
    );
  });

  test("flags a payout that needs more than the sending limit", () => {
    const result = convert(input("receive", "99999.99"));

    expect(result.error).toEqual({
      side: "receive",
      message: "You can send at most 1,000,000,000.00 OAT at once.",
    });
  });

  test("flags an amount of 0", () => {
    expect(convert(input("send", "0")).error).toEqual({
      side: "send",
      message: "Enter an amount above 0.",
    });
  });

  test("flags an amount too small to buy anything", () => {
    expect(convert(input("send", "0.01")).error).toEqual({
      side: "send",
      message: "This amount is too small to buy any GEM.",
    });
  });

  describe("into a currency that only pays out whole amounts", () => {
    const WHOLE_GEM = { ...GEM, wholePayouts: true };

    test("rounds the payout down", () => {
      const result = convert({ ...input("send", "1000"), to: WHOLE_GEM });

      expect(result.receiveText).toBe("99.00");
      expect(result.effectiveRate).toBeCloseTo(0.099, 6);
    });

    test("finds what to send for a whole payout", () => {
      const result = convert({ ...input("receive", "99"), to: WHOLE_GEM });

      expect(result.sendText).toBe("990.99");
      expect(result.receiveText).toBe("99");
      expect(result.error).toBeUndefined();
    });

    test("flags a payout with decimals", () => {
      const result = convert({ ...input("receive", "99.9"), to: WHOLE_GEM });

      expect(result.error).toEqual({
        side: "receive",
        message: "GEM only pays out whole amounts, like 12.",
      });
    });

    test("flags an amount worth less than one coin", () => {
      const result = convert({ ...input("send", "5"), to: WHOLE_GEM });

      expect(result.error?.message).toBe(
        "This amount is too small to buy any GEM.",
      );
    });
  });

  test("reports the rate this amount actually gets", () => {
    const result = convert(input("send", "1000"));

    expect(result.effectiveRate).toBeCloseTo(0.0999, 6);
  });
});
