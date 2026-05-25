import { config } from "../../config";
import { etDayPrefix, sumSettledPnlForEtDay } from "../../utils/pnl";
import type {
  PersistedState,
  RiskStatus,
  OpenPosition,
  TradeRecord,
} from "../../types";
import { createLogger } from "../../utils/logger";

const log = createLogger("risk");

function lossBudgetUsed(net: number): number {
  return Math.max(0, -net);
}

export class RiskManager {
  private state: PersistedState;
  private openPositions: OpenPosition[];
  private _kalshiBalance: number | null = null;
  private dailyRealizedPnlByPrefix = new Map<string, number>();

  constructor(state: PersistedState, positions: OpenPosition[]) {
    this.state = state;
    this.openPositions = positions;
    if (config.paperTrade && this.state.paperBalance === null) {
      this.state.paperBalance = config.paperInitialBalance;
      log.info("Paper balance initialized", {
        balance: this.state.paperBalance,
      });
    }
    this.maybeResetDailyLoss();
  }

  getPositions(): OpenPosition[] {
    return this.openPositions;
  }

  setPositions(positions: OpenPosition[]): void {
    this.openPositions = positions;
  }

  setDailyRealizedPnlByPrefix(map: Map<string, number>): void {
    this.dailyRealizedPnlByPrefix = map;
  }

  addPosition(pos: OpenPosition): void {
    this.openPositions.push(pos);
  }

  removePosition(ticker: string): void {
    this.openPositions = this.openPositions.filter((p) => p.ticker !== ticker);
  }

  private maybeResetDailyLoss(): void {
    const today = etDayPrefix();
    if (this.state.lastResetDate !== today) {
      log.info("Resetting daily P&L counter", {
        previousDate: this.state.lastResetDate,
        previousNetPnl: this.state.dailyNetRealizedPnl,
      });
      this.state.dailyNetRealizedPnl = 0;
      this.state.lastResetDate = today;
    }
  }

  private assetPrefix(ticker: string): string {
    const first = ticker.split("-")[0] ?? ticker;
    return first.replace(/\d+[Mm]$/, "") || first;
  }

  private dailyLossUsedForTicker(ticker?: string): number {
    if (!ticker) return lossBudgetUsed(this.state.dailyNetRealizedPnl);
    const prefix = this.assetPrefix(ticker);
    const byPrefix = this.dailyRealizedPnlByPrefix.get(prefix);
    if (typeof byPrefix === "number") return lossBudgetUsed(byPrefix);
    return lossBudgetUsed(this.state.dailyNetRealizedPnl);
  }

  canTrade(
    cost: number,
    opts?: {
      ticker?: string;
      riskCfg?: {
        maxPositionSize: number;
        maxOpenPositions: number;
        dailyLossLimit: number;
        totalCapitalLimit: number;
      };
    },
  ): { allowed: boolean; reason?: string } {
    this.maybeResetDailyLoss();
    const rc = opts?.riskCfg ?? config.risk;

    if (this.state.paused) {
      return { allowed: false, reason: "Bot is paused" };
    }

    if (this.openPositions.length >= rc.maxOpenPositions) {
      return {
        allowed: false,
        reason: `Max open positions reached (${this.openPositions.length}/${rc.maxOpenPositions})`,
      };
    }

    const perLeg = rc.maxPositionSize;
    const maxTradeCost = perLeg + 10;
    if (cost > maxTradeCost) {
      return {
        allowed: false,
        reason: `Position cost $${cost.toFixed(2)} exceeds max $${maxTradeCost}`,
      };
    }

    const deployed = this.getCapitalDeployed();
    if (deployed + cost > rc.totalCapitalLimit) {
      return {
        allowed: false,
        reason: `Would exceed capital limit`,
      };
    }

    const used = this.dailyLossUsedForTicker(opts?.ticker);
    if (used >= rc.dailyLossLimit) {
      return {
        allowed: false,
        reason: `Daily loss limit hit${opts?.ticker ? ` (${this.assetPrefix(opts.ticker)})` : ""}`,
      };
    }

    if (
      config.paperTrade &&
      this.state.paperBalance !== null &&
      cost > this.state.paperBalance
    ) {
      return {
        allowed: false,
        reason: `Insufficient paper balance`,
      };
    }

    return { allowed: true };
  }

  /**
   * Record a freshly opened trade. Mutates `state.paperBalance` in paper mode.
   *
   * Persistence is the caller's responsibility — Phase 4 hoisted `saveState`
   * out of the risk manager so each cycle flushes state once via
   * `CyclePersistence`.
   */
  recordTrade(cost: number): void {
    if (config.paperTrade && this.state.paperBalance !== null) {
      this.state.paperBalance -= cost;
    }
  }

  /**
   * Record a settlement. Recomputes daily realized P&L (bot-only), trips the
   * daily-loss auto-pause if hit, and updates paper balance.
   *
   * State persistence is again the caller's responsibility; the cycle flushes
   * via `CyclePersistence` at the end.
   */
  recordSettlement(
    pnl: number,
    positionCost: number | undefined,
    trades: TradeRecord[],
  ): void {
    this.maybeResetDailyLoss();
    // Bot risk metric: ignore Kalshi-app external trades — they aren't the
    // bot's losses to react to, and shouldn't trip the daily-loss pause.
    this.state.dailyNetRealizedPnl = sumSettledPnlForEtDay(trades, undefined, {
      excludeExternal: true,
    });

    const used = lossBudgetUsed(this.state.dailyNetRealizedPnl);
    if (used >= config.risk.dailyLossLimit) {
      log.error("Daily loss limit hit — pausing bot");
      this.state.paused = true;
    }

    if (
      config.paperTrade &&
      this.state.paperBalance !== null &&
      positionCost !== undefined
    ) {
      const payout = positionCost + pnl;
      this.state.paperBalance += payout;
    }
  }

  getCapitalDeployed(): number {
    return this.openPositions.reduce((sum, p) => sum + p.totalCost, 0);
  }

  setKalshiBalance(balanceCents: number): void {
    this._kalshiBalance = balanceCents / 100;
  }

  getStatus(): RiskStatus {
    this.maybeResetDailyLoss();
    const net = this.state.dailyNetRealizedPnl;
    return {
      dailyNetRealizedPnl: net,
      dailyLossUsed: lossBudgetUsed(net),
      dailyLossLimit: config.risk.dailyLossLimit,
      openPositions: this.openPositions.length,
      maxOpenPositions: config.risk.maxOpenPositions,
      capitalDeployed: this.getCapitalDeployed(),
      totalCapitalLimit: config.risk.totalCapitalLimit,
      paperBalance: this.state.paperBalance,
      kalshiBalance: this._kalshiBalance,
    };
  }

  isPaused(): boolean {
    return this.state.paused;
  }

  /**
   * Toggle the bot's paused flag. Persistence is the caller's responsibility
   * (cycle handlers flush `state` once via `CyclePersistence`).
   */
  setPaused(paused: boolean): void {
    this.state.paused = paused;
  }

  getState(): PersistedState {
    return this.state;
  }
}
