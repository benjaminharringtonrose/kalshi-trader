/**
 * Trade-taken push notifications (Expo Push API).
 * @see docs/PUSH_NOTIFICATIONS.md
 */
import { Expo, type ExpoPushMessage } from "expo-server-sdk";
import { db } from "../persistence/firestore-persistence";
import type { TradeRecord } from "../types";
import { formatTickerShort } from "../utils/ticker-display";
import { createLogger } from "../utils/logger";

const log = createLogger("push-notifications");

const expo = new Expo();

export type PushDeviceRecord = {
  expoPushToken: string;
  platform?: string;
  updatedAt?: string;
  enabled?: boolean;
};

const pushDevicesCol = () =>
  db.collection("bot").doc("pushDevices").collection("devices");

/** When false, Kalshi portfolio import rows (`external: true`) do not trigger push. */
export const PUSH_ON_EXTERNAL_TRADES_FOR_TESTING = true;

/** Paper bot entries/settlements — default on; set `PUSH_ON_PAPER_TRADES=false` to disable. */
export function pushOnPaperTradesEnabled(): boolean {
  const raw = process.env["PUSH_ON_PAPER_TRADES"]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") {
    return false;
  }
  return true;
}

/** Open entries — live + paper (when enabled); excludes hedges; external optional (see flag). */
export function shouldSendTradeTakenPush(trade: TradeRecord): boolean {
  if (trade.status !== "open") return false;
  if (trade.paperTrade === true && !pushOnPaperTradesEnabled()) return false;
  if (trade.strategy === "hedge") return false;
  if (trade.external === true && !PUSH_ON_EXTERNAL_TRADES_FOR_TESTING) {
    return false;
  }
  return true;
}

export function isSettledTradeWithPnl(trade: TradeRecord): boolean {
  return trade.status === "settled" && trade.pnl !== null;
}

/** Settled rows — same exclusions as entry pushes except for external trades. */
export function shouldSendTradeSettledPush(trade: TradeRecord): boolean {
  if (!isSettledTradeWithPnl(trade)) return false;
  if (trade.paperTrade === true && !pushOnPaperTradesEnabled()) return false;
  if (trade.strategy === "hedge") return false;
  return true;
}

export function isNewSettlementTransition(
  before: TradeRecord,
  after: TradeRecord,
): boolean {
  return !isSettledTradeWithPnl(before) && isSettledTradeWithPnl(after);
}

/** USD amounts in push copy — 4 decimal places (entry price, P&L). */
export function formatPushUsd(amount: number): string {
  if (!Number.isFinite(amount)) return "0.0000";
  return amount.toFixed(4);
}

export function buildTradeTakenPushContent(trade: TradeRecord): {
  title: string;
  body: string;
} {
  const side: "yes" | "no" = trade.yesContracts > 0 ? "yes" : "no";
  const contracts = side === "yes" ? trade.yesContracts : trade.noContracts;
  const price = side === "yes" ? trade.yesPrice : trade.noPrice;
  const isTopUp = (trade.entryReason ?? "").toLowerCase().startsWith("top-up");
  const label = formatTickerShort(trade.ticker);
  const paper = trade.paperTrade === true;
  const title = trade.external
    ? paper
      ? "Paper external trade"
      : "External trade"
    : isTopUp
      ? paper
        ? "Paper top-up"
        : "Trade top-up"
      : paper
        ? "Paper trade taken"
        : "Trade taken";
  const body = `${isTopUp ? "Top-up: " : ""}${label} — ${contracts} ${side.toUpperCase()} @ $${formatPushUsd(price)}`;
  return { title, body };
}

export function buildTradeSettledPushContent(trade: TradeRecord): {
  title: string;
  body: string;
} {
  const side: "yes" | "no" = trade.yesContracts > 0 ? "yes" : "no";
  const contracts = side === "yes" ? trade.yesContracts : trade.noContracts;
  const isTopUp = (trade.entryReason ?? "").toLowerCase().startsWith("top-up");
  const label = formatTickerShort(trade.ticker);
  const pnl = trade.pnl ?? 0;
  const isWin = pnl > 0;
  const paper = trade.paperTrade === true;
  const title = trade.external
    ? isWin
      ? paper
        ? "Paper external trade won"
        : "External trade won"
      : paper
        ? "Paper external trade lost"
        : "External trade lost"
    : isTopUp
      ? isWin
        ? paper
          ? "Paper top-up won"
          : "Top-up won"
        : paper
          ? "Paper top-up lost"
          : "Top-up lost"
      : isWin
        ? paper
          ? "Paper trade won"
          : "Trade won"
        : paper
          ? "Paper trade lost"
          : "Trade lost";
  const body = `${isTopUp ? "Top-up: " : ""}${label} — ${contracts} ${side.toUpperCase()} — P&L: $${formatPushUsd(pnl)}`;
  return { title, body };
}

export async function sendExpoPushBroadcast(
  title: string,
  body: string,
): Promise<void> {
  const tokens = await loadEnabledPushTokens();
  if (tokens.length === 0) {
    log.info("no push devices registered");
    return;
  }

  const messages: ExpoPushMessage[] = tokens.map((to) => ({
    to,
    title,
    body,
    sound: "default",
  }));

  const chunks = expo.chunkPushNotifications(messages);
  for (const chunk of chunks) {
    const tickets = await expo.sendPushNotificationsAsync(chunk);
    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      if (ticket.status === "error") {
        log.warn("expo push ticket error", {
          title,
          token: chunk[i]?.to,
          message: ticket.message,
          details: ticket.details,
        });
      }
    }
  }
}

export async function loadEnabledPushTokens(): Promise<string[]> {
  const snap = await pushDevicesCol().get();
  const tokens: string[] = [];
  for (const d of snap.docs) {
    const data = d.data() as PushDeviceRecord;
    if (data.enabled === false) continue;
    const token = data.expoPushToken;
    if (token && Expo.isExpoPushToken(token)) tokens.push(token);
  }
  return tokens;
}

export async function sendTradeTakenPush(trade: TradeRecord): Promise<void> {
  const { title, body } = buildTradeTakenPushContent(trade);
  await sendExpoPushBroadcast(title, body);
}

export async function sendTradeSettledPush(trade: TradeRecord): Promise<void> {
  const { title, body } = buildTradeSettledPushContent(trade);
  await sendExpoPushBroadcast(title, body);
}
