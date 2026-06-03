import { describe, expect, it } from "vitest";
import {
  buildTradeSettledPushContent,
  buildTradeTakenPushContent,
  formatPushUsd,
  isNewSettlementTransition,
  shouldSendTradeSettledPush,
  shouldSendTradeTakenPush,
} from "../services/push-notifications";
import type { TradeRecord } from "../types";

function baseTrade(overrides: Partial<TradeRecord> = {}): TradeRecord {
  return {
    id: "t1",
    ticker: "KXSOL15M-26APR070845-45",
    title: "SOL 15m",
    yesOrderId: "y1",
    noOrderId: "",
    yesPrice: 0.42,
    noPrice: 0,
    yesContracts: 5,
    noContracts: 0,
    totalCost: 2.1,
    totalFees: 0.05,
    edgePct: 0.1,
    status: "open",
    pnl: null,
    settledAt: null,
    marketCloseAt: null,
    createdAt: "2026-04-07T12:00:00.000Z",
    ...overrides,
  };
}

describe("shouldSendTradeTakenPush", () => {
  it("allows live open bot entries", () => {
    expect(shouldSendTradeTakenPush(baseTrade())).toBe(true);
  });

  it("allows paper trades by default", () => {
    expect(shouldSendTradeTakenPush(baseTrade({ paperTrade: true }))).toBe(true);
  });

  it("blocks paper trades when PUSH_ON_PAPER_TRADES=false", () => {
    const prev = process.env["PUSH_ON_PAPER_TRADES"];
    process.env["PUSH_ON_PAPER_TRADES"] = "false";
    try {
      expect(shouldSendTradeTakenPush(baseTrade({ paperTrade: true }))).toBe(false);
    } finally {
      if (prev === undefined) delete process.env["PUSH_ON_PAPER_TRADES"];
      else process.env["PUSH_ON_PAPER_TRADES"] = prev;
    }
  });

  it("blocks hedges", () => {
    expect(
      shouldSendTradeTakenPush(baseTrade({ strategy: "hedge" })),
    ).toBe(false);
  });

  it("allows external imports while testing flag is on", () => {
    expect(shouldSendTradeTakenPush(baseTrade({ external: true }))).toBe(true);
  });

  it("blocks non-open trades", () => {
    expect(shouldSendTradeTakenPush(baseTrade({ status: "settled" }))).toBe(
      false,
    );
  });
});

describe("formatPushUsd", () => {
  it("formats to 4 decimal places", () => {
    expect(formatPushUsd(0.42)).toBe("0.4200");
    expect(formatPushUsd(17.80987)).toBe("17.8099");
    expect(formatPushUsd(-3.5)).toBe("-3.5000");
  });
});

describe("buildTradeTakenPushContent", () => {
  it("formats a live entry push", () => {
    expect(buildTradeTakenPushContent(baseTrade())).toEqual({
      title: "Trade taken",
      body: "SOL 8:45 — 5 YES @ $0.4200",
    });
  });

  it("formats an external trade push", () => {
    expect(buildTradeTakenPushContent(baseTrade({ external: true }))).toEqual({
      title: "External trade",
      body: "SOL 8:45 — 5 YES @ $0.4200",
    });
  });

  it("formats a top-up push", () => {
    expect(
      buildTradeTakenPushContent(
        baseTrade({ entryReason: "top-up: momentum continuation" }),
      ),
    ).toEqual({
      title: "Trade top-up",
      body: "Top-up: SOL 8:45 — 5 YES @ $0.4200",
    });
  });

  it("formats a paper entry push", () => {
    expect(buildTradeTakenPushContent(baseTrade({ paperTrade: true }))).toEqual({
      title: "Paper trade taken",
      body: "SOL 8:45 — 5 YES @ $0.4200",
    });
  });
});

describe("shouldSendTradeSettledPush", () => {
  it("allows live settled trades with pnl", () => {
    expect(
      shouldSendTradeSettledPush(
        baseTrade({ status: "settled", pnl: 1.25, settledAt: "2026-04-07T13:00:00.000Z" }),
      ),
    ).toBe(true);
  });

  it("allows paper settled trades by default", () => {
    expect(
      shouldSendTradeSettledPush(
        baseTrade({
          status: "settled",
          pnl: 1.25,
          settledAt: "2026-04-07T13:00:00.000Z",
          paperTrade: true,
        }),
      ),
    ).toBe(true);
  });

  it("blocks hedges", () => {
    expect(
      shouldSendTradeSettledPush(
        baseTrade({
          status: "settled",
          pnl: -1,
          settledAt: "2026-04-07T13:00:00.000Z",
          strategy: "hedge",
        }),
      ),
    ).toBe(false);
  });

  it("blocks open trades", () => {
    expect(shouldSendTradeSettledPush(baseTrade())).toBe(false);
  });
});

describe("isNewSettlementTransition", () => {
  it("detects open to settled transitions", () => {
    const before = baseTrade();
    const after = baseTrade({
      status: "settled",
      pnl: 2.5,
      settledAt: "2026-04-07T13:00:00.000Z",
    });
    expect(isNewSettlementTransition(before, after)).toBe(true);
  });

  it("ignores pnl updates on already-settled trades", () => {
    const before = baseTrade({
      status: "settled",
      pnl: 2.5,
      settledAt: "2026-04-07T13:00:00.000Z",
    });
    const after = baseTrade({
      status: "settled",
      pnl: 2.75,
      settledAt: "2026-04-07T13:00:00.000Z",
    });
    expect(isNewSettlementTransition(before, after)).toBe(false);
  });
});

describe("buildTradeSettledPushContent", () => {
  it("formats a winning settlement push", () => {
    expect(
      buildTradeSettledPushContent(
        baseTrade({
          status: "settled",
          pnl: 17.81,
          settledAt: "2026-04-07T13:00:00.000Z",
        }),
      ),
    ).toEqual({
      title: "Trade won",
      body: "SOL 8:45 — 5 YES — P&L: $17.8100",
    });
  });

  it("formats a losing settlement push", () => {
    expect(
      buildTradeSettledPushContent(
        baseTrade({
          status: "settled",
          pnl: -3.5,
          settledAt: "2026-04-07T13:00:00.000Z",
        }),
      ),
    ).toEqual({
      title: "Trade lost",
      body: "SOL 8:45 — 5 YES — P&L: $-3.5000",
    });
  });

  it("formats an external winning settlement push", () => {
    expect(
      buildTradeSettledPushContent(
        baseTrade({
          status: "settled",
          pnl: 4.2,
          settledAt: "2026-04-07T13:00:00.000Z",
          external: true,
        }),
      ),
    ).toEqual({
      title: "External trade won",
      body: "SOL 8:45 — 5 YES — P&L: $4.2000",
    });
  });

  it("formats a top-up settlement push", () => {
    expect(
      buildTradeSettledPushContent(
        baseTrade({
          status: "settled",
          pnl: 1.1,
          settledAt: "2026-04-07T13:00:00.000Z",
          entryReason: "top-up: momentum continuation",
        }),
      ),
    ).toEqual({
      title: "Top-up won",
      body: "Top-up: SOL 8:45 — 5 YES — P&L: $1.1000",
    });
  });

  it("formats a paper settlement push", () => {
    expect(
      buildTradeSettledPushContent(
        baseTrade({
          status: "settled",
          pnl: -2,
          settledAt: "2026-04-07T13:00:00.000Z",
          paperTrade: true,
        }),
      ),
    ).toEqual({
      title: "Paper trade lost",
      body: "SOL 8:45 — 5 YES — P&L: $-2.0000",
    });
  });
});
