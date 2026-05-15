/**
 * Compare Coinbase spot indicators at entry for in-band AI false positives vs wins.
 *
 *   cd functions && npm run build && node lib/scripts/analyze-fp-spot-context.js
 */
import * as dotenv from "dotenv";
import * as path from "path";
import { CBAdvancedTradeClient } from "coinbase-api";
import { buildAiModelConfigFromEnv } from "../config";
import { loadTrades } from "../persistence/firestore-persistence";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import {
  KALSHI_PREFIX_TO_COINBASE,
  type CandleRow,
} from "../services/coinbase-service";
import type { TradeRecord } from "../types";

const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });

function assetPrefix(ticker: string): string {
  const head = ticker.split("-")[0] ?? ticker;
  const m = head.match(/^(KX[A-Z]+)/);
  return m?.[1] ?? head.replace(/\d+[Mm]$/i, "");
}

function computeATR(candles: CandleRow[]): number {
  if (candles.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!;
    const curr = candles[i]!;
    sum += Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close),
    );
  }
  return sum / (candles.length - 1);
}

function computeRSI(candles: CandleRow[], period = 14): number {
  if (candles.length < period + 1) return 50;
  const changes: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    changes.push(candles[i]!.close - candles[i - 1]!.close);
  }
  const recent = changes.slice(-period);
  let avgGain = 0;
  let avgLoss = 0;
  for (const c of recent) {
    if (c > 0) avgGain += c;
    else avgLoss += Math.abs(c);
  }
  avgGain /= period;
  avgLoss /= period;
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

function computeEMA(candles: CandleRow[], period: number): number {
  if (candles.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = candles[0]!.close;
  for (let i = 1; i < candles.length; i++) {
    ema = (candles[i]!.close - ema) * k + ema;
  }
  return ema;
}

function computeVolumeTrend(candles: CandleRow[]): number {
  if (candles.length < 6) return 1;
  const recent = candles.slice(-3);
  const prior = candles.slice(-6, -3);
  const recentVol = recent.reduce((s, c) => s + c.volume, 0);
  const priorVol = prior.reduce((s, c) => s + c.volume, 0);
  return priorVol > 0 ? recentVol / priorVol : 1;
}

function spotMomentumPct(candles: CandleRow[]): number {
  if (candles.length < 2) return 0;
  const first = candles[0]!.open;
  const last = candles[candles.length - 1]!.close;
  return first === 0 ? 0 : ((last - first) / first) * 100;
}

async function fetchCandlesAt(
  client: CBAdvancedTradeClient,
  productId: string,
  endUnixSec: number,
  count = 20,
): Promise<CandleRow[]> {
  const start = endUnixSec - count * 60 - 120;
  const resp = await client.getProductCandles({
    product_id: productId,
    granularity: "ONE_MINUTE",
    start: String(start),
    end: String(endUnixSec + 60),
  });
  const raw = (
    resp as {
      candles?: Array<{
        start: string;
        open: string;
        high: string;
        low: string;
        close: string;
        volume: string;
      }>;
    }
  ).candles;
  if (!raw?.length) return [];
  return raw
    .map((c) => ({
      start: parseInt(c.start, 10),
      open: parseFloat(c.open),
      high: parseFloat(c.high),
      low: parseFloat(c.low),
      close: parseFloat(c.close),
      volume: parseFloat(c.volume),
    }))
    .sort((a, b) => a.start - b.start);
}

interface RowMetrics {
  id: string;
  ticker: string;
  side: string;
  pnl: number;
  aiP: number;
  edgePct: number;
  spotVsStrikePct: number | null;
  trendDisp: number | null;
  trendVol: number | null;
  sizingStrength: number | null;
  rsi: number;
  volumeTrend: number;
  atrPct: number;
  spotMomPct: number;
  emaCrossUp: boolean;
  isTopUp: boolean;
  minutesToClose: number | null;
}

function avg(nums: number[]): number {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

async function main(): Promise<void> {
  ensureAdminApp();
  const ai = buildAiModelConfigFromEnv();
  const trades = await loadTrades();
  const settled = trades.filter(
    (t) =>
      t.status === "settled" &&
      t.pnl != null &&
      t.aiPredWinProb != null &&
      t.aiPredWinProb >= ai.confidenceLowerBound &&
      t.aiPredWinProb <= ai.confidenceUpperBound,
  );

  const isFp = (t: TradeRecord) =>
    (t.aiPredWinProb ?? 0) >= ai.confidenceThreshold && (t.pnl ?? 0) < 0;
  const isTp = (t: TradeRecord) =>
    (t.aiPredWinProb ?? 0) >= ai.confidenceThreshold && (t.pnl ?? 0) > 0;

  const fps = settled.filter(isFp);
  const tps = settled.filter(isTp);

  const apiKey = process.env["COINBASE_API_KEY"]?.trim();
  const apiSecret = process.env["COINBASE_API_SECRET"]?.trim();
  if (!apiKey || !apiSecret) {
    console.error("Need COINBASE_API_KEY and COINBASE_API_SECRET in functions/.env");
    process.exit(1);
  }
  const client = new CBAdvancedTradeClient({ apiKey, apiSecret });

  const enrich = async (t: TradeRecord): Promise<RowMetrics | null> => {
    const prefix = assetPrefix(t.ticker);
    const productId = KALSHI_PREFIX_TO_COINBASE[prefix];
    if (!productId) return null;
    const entryMs = Date.parse(t.createdAt);
    if (!Number.isFinite(entryMs)) return null;
    const endSec = Math.floor(entryMs / 1000);
    let candles: CandleRow[] = [];
    try {
      candles = await fetchCandlesAt(client, productId, endSec, 20);
    } catch {
      return null;
    }
    if (candles.length < 5) return null;
    const spot = candles[candles.length - 1]!.close;
    const atr = computeATR(candles);
    const rsi = computeRSI(candles);
    const ema5 = computeEMA(candles, 5);
    const ema9 = computeEMA(candles, 9);
    const side =
      (t.yesContracts ?? 0) >= (t.noContracts ?? 0) ? "YES" : "NO";
  let mtc: number | null = null;
    if (t.marketCloseAt) {
      mtc =
        (Date.parse(t.marketCloseAt) - entryMs) / 60000;
      if (!Number.isFinite(mtc)) mtc = null;
    }
    return {
      id: t.id,
      ticker: t.ticker,
      side,
      pnl: t.pnl ?? 0,
      aiP: t.aiPredWinProb ?? 0,
      edgePct: t.edgePct ?? 0,
      spotVsStrikePct: t.entrySpotVsStrikePct ?? null,
      trendDisp: t.entryTrendDisplacement ?? null,
      trendVol: t.entryTrendVolatility ?? null,
      sizingStrength: t.sizingStrength ?? null,
      rsi,
      volumeTrend: computeVolumeTrend(candles),
      atrPct: spot > 0 ? (atr / spot) * 100 : 0,
      spotMomPct: spotMomentumPct(candles),
      emaCrossUp: ema5 > ema9,
      isTopUp: (t.entryReason ?? "").toLowerCase().includes("top-up"),
      minutesToClose: mtc,
    };
  };

  const fpRows: RowMetrics[] = [];
  for (const t of fps) {
    const row = await enrich(t);
    if (row) fpRows.push(row);
    await new Promise((r) => setTimeout(r, 120));
  }
  const tpSample = tps.slice(0, Math.max(fpRows.length * 3, 30));
  const tpRows: RowMetrics[] = [];
  for (const t of tpSample) {
    const row = await enrich(t);
    if (row) tpRows.push(row);
    await new Promise((r) => setTimeout(r, 120));
  }

  const summarize = (label: string, rows: RowMetrics[]) => {
    console.log(`\n=== ${label} (n=${rows.length}) ===`);
    if (rows.length === 0) return;
    const yes = rows.filter((r) => r.side === "YES");
    const no = rows.filter((r) => r.side === "NO");
    console.log(
      JSON.stringify(
        {
          avgAiP: avg(rows.map((r) => r.aiP)),
          avgEdge: avg(rows.map((r) => r.edgePct)),
          avgRsi: avg(rows.map((r) => r.rsi)),
          avgVolumeTrend: avg(rows.map((r) => r.volumeTrend)),
          avgAtrPct: avg(rows.map((r) => r.atrPct)),
          avgSpotMomPct: avg(rows.map((r) => r.spotMomPct)),
          avgSpotVsStrike: avg(
            rows
              .map((r) => r.spotVsStrikePct)
              .filter((x): x is number => x != null),
          ),
          avgTrendDisp: avg(
            rows.map((r) => r.trendDisp).filter((x): x is number => x != null),
          ),
          pctEmaCrossUp: rows.filter((r) => r.emaCrossUp).length / rows.length,
          pctTopUp: rows.filter((r) => r.isTopUp).length / rows.length,
          pctRsiOver70: rows.filter((r) => r.rsi > 70).length / rows.length,
          pctRsiUnder30: rows.filter((r) => r.rsi < 30).length / rows.length,
          pctVolTrendBelow06: rows.filter((r) => r.volumeTrend < 0.6).length / rows.length,
          pctNearStrikeAbs02:
            rows.filter(
              (r) =>
                r.spotVsStrikePct != null &&
                Math.abs(r.spotVsStrikePct) <= 0.25,
            ).length / rows.length,
          yesCount: yes.length,
          noCount: no.length,
        },
        null,
        2,
      ),
    );
  };

  console.log(`In-band FP: ${fps.length}, TP: ${tps.length}`);
  summarize("False positives (Coinbase at entry)", fpRows);
  summarize("True positives (sample)", tpRows);

  console.log("\n=== FP detail ===");
  for (const r of fpRows.sort((a, b) => a.pnl - b.pnl)) {
    const rsiFlag =
      r.side === "YES" && r.rsi > 70
        ? "RSI-high-YES"
        : r.side === "NO" && r.rsi < 30
          ? "RSI-low-NO"
          : "";
    const volFlag = r.volumeTrend < 0.6 ? "weak-vol" : "";
    const strikeFlag =
      r.spotVsStrikePct != null && Math.abs(r.spotVsStrikePct) <= 0.25
        ? "near-strike"
        : "";
    console.log(
      [
        r.ticker.split("-")[0],
        r.side,
        `pnl=${r.pnl.toFixed(2)}`,
        `ai=${(r.aiP * 100).toFixed(0)}%`,
        `rsi=${r.rsi.toFixed(0)}`,
        `volTr=${r.volumeTrend.toFixed(2)}`,
        `atr%=${r.atrPct.toFixed(3)}`,
        `spotMom=${r.spotMomPct.toFixed(2)}%`,
        `spotStr=${r.spotVsStrikePct?.toFixed(2) ?? "—"}`,
        `disp=${r.trendDisp?.toFixed(3) ?? "—"}`,
        [rsiFlag, volFlag, strikeFlag].filter(Boolean).join(",") || "—",
      ].join(" | "),
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
