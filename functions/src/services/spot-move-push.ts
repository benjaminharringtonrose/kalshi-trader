/**
 * Big Coinbase spot-move push alerts (trading engine).
 * @see docs/PUSH_NOTIFICATIONS.md
 */
import { config } from "../config";
import type { PersistedState } from "../types";
import {
  candleWindowMovePct,
  coinbaseProductId,
  type CoinbaseService,
} from "./coinbase-service";
import { sendExpoPushBroadcast } from "./push-notifications";
import { createLogger } from "../utils/logger";

const log = createLogger("spot-move-push");

const PREFIX_LABEL: Record<string, string> = {
  KXBTC: "BTC",
  KXETH: "ETH",
  KXSOL: "SOL",
  KXXRP: "XRP",
  KXDOGE: "DOGE",
  KXBNB: "BNB",
  KXHYPE: "HYPE",
  KXLTC: "LTC",
  KXADA: "ADA",
  KXLINK: "LINK",
  KXAVAX: "AVAX",
  KXDOT: "DOT",
  KXSHIB: "SHIB",
  KXTON: "TON",
  KXTRX: "TRX",
  KXBCH: "BCH",
};

export function spotMoveAssetLabel(kalshiPrefix: string): string {
  return PREFIX_LABEL[kalshiPrefix] ?? kalshiPrefix.replace(/^KX/, "");
}

export function buildSpotMovePushContent(input: {
  label: string;
  movePct: number;
  windowMinutes: number;
}): { title: string; body: string } {
  const sign = input.movePct >= 0 ? "+" : "";
  const title = `${input.label} moved ${sign}${input.movePct.toFixed(1)}%`;
  const body = `${input.windowMinutes}m Coinbase spot move`;
  return { title, body };
}

export function isSpotMoveCooldownActive(
  lastPushAtMs: number | undefined,
  nowMs: number,
  cooldownMs: number,
): boolean {
  if (!lastPushAtMs || cooldownMs <= 0) return false;
  return nowMs - lastPushAtMs < cooldownMs;
}

export function spotMoveMinMovePctForPrefix(
  cfg: {
    defaultMinMovePct: number;
    minMovePctByPrefix: Record<string, number>;
  },
  prefix: string,
): number {
  const v = cfg.minMovePctByPrefix[prefix];
  return Number.isFinite(v)
    ? Math.max(0.05, Math.min(10, v))
    : cfg.defaultMinMovePct;
}

/**
 * Checks watched assets for large short-window moves and sends at most one push
 * per asset per cooldown window. Mutates `state.spotMovePushLastByPrefix` when
 * a push is sent. Returns true if state was updated (caller should save).
 */
export async function maybeNotifySpotPriceMoves(
  state: PersistedState,
  coinbase: CoinbaseService,
): Promise<boolean> {
  const cfg = config.spotMovePush;
  if (!cfg.enabled || !config.coinbase.enabled) return false;

  const nowMs = Date.now();
  const cooldownMs = cfg.cooldownMinutes * 60_000;
  const lastByPrefix = { ...(state.spotMovePushLastByPrefix ?? {}) };
  let dirty = false;

  for (const prefix of cfg.watchPrefixes) {
    const productId = coinbaseProductId(prefix);
    if (!productId) continue;

    const last = lastByPrefix[prefix];
    if (isSpotMoveCooldownActive(last?.lastPushAtMs, nowMs, cooldownMs)) {
      continue;
    }

    const candleCount = Math.max(cfg.windowMinutes + 2, 6);
    const candles = await coinbase.getRecentCandles(productId, candleCount);
    const movePct = candleWindowMovePct(candles, cfg.windowMinutes);
    const minMovePct = spotMoveMinMovePctForPrefix(cfg, prefix);
    if (!Number.isFinite(movePct) || Math.abs(movePct) < minMovePct) {
      continue;
    }

    const label = spotMoveAssetLabel(prefix);
    const { title, body } = buildSpotMovePushContent({
      label,
      movePct,
      windowMinutes: cfg.windowMinutes,
    });

    try {
      await sendExpoPushBroadcast(title, body);
      lastByPrefix[prefix] = { lastPushAtMs: nowMs, lastMovePct: movePct };
      dirty = true;
      log.info("spot move push sent", {
        prefix,
        label,
        movePct: Number(movePct.toFixed(2)),
        windowMinutes: cfg.windowMinutes,
      });
    } catch (err) {
      log.warn("spot move push failed", {
        prefix,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (dirty) {
    state.spotMovePushLastByPrefix = lastByPrefix;
  }
  return dirty;
}
