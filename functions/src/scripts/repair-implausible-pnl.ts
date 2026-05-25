/**
 * One-shot repair for settled rows whose P&L is wrong.
 *
 * Reconciles every settled trade against (1) its actual Kalshi fills and
 * (2) the market's settlement result. Fixes:
 *   - Cost-share allocation bugs (mixed yes/no rows on the same ticker)
 *   - Implausible P&L outside hold-to-expiry bounds
 *   - Stored P&L that diverges from per-trade contract math (fees / rounding)
 *
 * Run: cd functions && npm run repair:implausible:pnl
 */

import * as admin from "firebase-admin";
import * as path from "path";
import type { Fill } from "kalshi-typescript";
import type { TradeRecord } from "../types";
import { isExternalTrade } from "../utils/trade-filters";
import {
  inferHoldToExpiryPnl,
  isImplausibleTradePnl,
  tradeNeedsComputedMarketFallback,
} from "../services/settlement-pnl-strategy";
import { reconcileSettlementPnlAgainstMarkets } from "../services/settlement-pnl-reconcile";
import { getMarketLiveOrHistorical } from "../services/kalshi-market-lookup";
import { getPortfolioApi } from "../services/kalshi-client";
import { loadTrades } from "../persistence/firestore-persistence";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

function initAdmin(): void {
  if (admin.apps.length) return;
  const localKeyPath = path.resolve(process.cwd(), "service-account.json");
  admin.initializeApp({
    credential: admin.credential.cert(localKeyPath),
    projectId: process.env.GCLOUD_PROJECT ?? DEFAULT_PROJECT,
  });
}

function asTrade(id: string, data: admin.firestore.DocumentData): TradeRecord {
  return { ...(data as TradeRecord), id };
}

async function fetchAllFills(): Promise<Fill[]> {
  const api = getPortfolioApi();
  const fills: Fill[] = [];
  let cursor: string | undefined;
  for (;;) {
    const r = await api.getFills(
      undefined,
      undefined,
      undefined,
      undefined,
      100,
      cursor,
    );
    fills.push(...(r.data.fills ?? []));
    const next = r.data.cursor?.trim();
    if (!next) break;
    cursor = next;
  }
  return fills;
}

async function main(): Promise<void> {
  initAdmin();
  const snap = await admin.firestore().collection("trades").get();
  const trades = snap.docs.map((d) => asTrade(d.id, d.data()));

  const liveBotImplausible = trades.filter(
    (t) =>
      t.status === "settled" &&
      t.pnl != null &&
      !isExternalTrade(t) &&
      t.paperTrade !== true &&
      tradeNeedsComputedMarketFallback(t),
  );

  console.log(
    `[repair:implausible] ${liveBotImplausible.length} live bot rows need repair`,
  );

  console.log("[repair:implausible] Loading Kalshi fills...");
  let fills: Fill[] = [];
  try {
    fills = await fetchAllFills();
    console.log(`[repair:implausible] loaded ${fills.length} fills`);
  } catch (err) {
    console.warn(
      "[repair:implausible] fill fetch failed; will fall back to stored-contract math",
      err instanceof Error ? err.message : String(err),
    );
  }

  let reconcileUpdated = 0;
  try {
    const result = await reconcileSettlementPnlAgainstMarkets(
      await loadTrades(),
      getMarketLiveOrHistorical,
      { fills },
    );
    reconcileUpdated = result.updated;
    console.log(
      `[repair:implausible] reconcile updated ${result.updated}/${result.checked}`,
    );
  } catch (err) {
    console.warn(
      "[repair:implausible] reconcile pass failed, using inference fallback",
      err instanceof Error ? err.message : String(err),
    );
  }

  const afterReconcile = (await admin.firestore().collection("trades").get()).docs.map(
    (d) => asTrade(d.id, d.data()),
  );

  let batch = admin.firestore().batch();
  let inferredUpdates = 0;
  let batchCount = 0;

  async function flushBatch(): Promise<void> {
    if (batchCount === 0) return;
    await batch.commit();
    batch = admin.firestore().batch();
    batchCount = 0;
  }

  for (const trade of afterReconcile) {
    if (
      trade.status !== "settled" ||
      trade.pnl == null ||
      isExternalTrade(trade) ||
      trade.paperTrade === true ||
      !tradeNeedsComputedMarketFallback(trade)
    ) {
      continue;
    }
    const inferred = inferHoldToExpiryPnl(trade);
    if (inferred === null || isImplausibleTradePnl(trade, inferred)) continue;
    if (Math.abs(inferred - trade.pnl) < 0.005) continue;
    console.log(
      `  ${trade.id.slice(0, 8)} ${trade.ticker} ${trade.pnl.toFixed(2)} -> ${inferred.toFixed(2)}`,
    );
    batch.update(admin.firestore().collection("trades").doc(trade.id), {
      pnl: inferred,
    });
    inferredUpdates++;
    batchCount++;
    if (batchCount >= 400) {
      await flushBatch();
    }
  }

  if (batchCount > 0) {
    await batch.commit();
  }

  const final = (await admin.firestore().collection("trades").get()).docs.map((d) =>
    asTrade(d.id, d.data()),
  );
  const liveNet = final
    .filter(
      (t) =>
        t.status === "settled" &&
        t.pnl != null &&
        !isExternalTrade(t) &&
        t.paperTrade !== true,
    )
    .reduce((s, t) => s + (t.pnl ?? 0), 0);

  console.log(
    `[repair:implausible] done — reconcile ${reconcileUpdated}, inferred ${inferredUpdates}, live bot net ${Math.round(liveNet * 100) / 100}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
