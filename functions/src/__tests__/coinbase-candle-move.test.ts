import { describe, expect, it } from "vitest";
import {
  candleWindowMovePct,
  type CandleRow,
} from "../services/coinbase-service";

function candle(close: number, open = close): CandleRow {
  return {
    start: 0,
    open,
    high: close,
    low: close,
    close,
    volume: 1,
  };
}

describe("candleWindowMovePct", () => {
  it("returns 0 with insufficient candles", () => {
    expect(candleWindowMovePct([candle(100)], 5)).toBe(0);
  });

  it("computes signed % over the window", () => {
    const candles = [
      candle(100, 100),
      candle(101, 100),
      candle(102, 101),
      candle(103, 102),
    ];
    expect(candleWindowMovePct(candles, 3)).toBeCloseTo(3, 5);
  });
});
