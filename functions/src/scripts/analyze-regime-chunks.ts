/**
 * Coinbase spot candles + P&L by 12h windows since the first trade (from trades dump).
 *
 * For each 12h chunk anchored at the earliest included trade's `createdAt`, fetches
 * Coinbase Advanced Trade candles (default product BTC-USD) and labels a simple
 * local regime (direction, trend vs chop, volatility tier). Sums settled P&L whose
 * `settledAt` falls in that chunk (same convention as analyze:loss:trends).
 *
 * Input:
 * - functions/reports/trades-dump.json (default)
 * - TRADES_DUMP_IN to override path
 *
 * Output:
 * - functions/reports/regime-chunks-analysis.json (default)
 * - REGIME_CHUNKS_OUT to override
 *
 * Env:
 * - COINBASE_API_KEY, COINBASE_API_SECRET (required — candles use private brokerage API)
 * - REGIME_PRODUCT_ID (default BTC-USD)
 * - INCLUDE_PAPER_TRADES=true to include paper trades in first-trade anchor and P&L
 *
 * CLI flags: --product ETH-USD  --include-paper
 *
 * Run:
 *   cd functions && npm run analyze:regime:chunks
 */

import * as fs from "fs";
import * as path from "path";
import { CBAdvancedTradeClient } from "coinbase-api";

type DumpTradeEnvelope = {
  tradeId?: string;
  classification?: string;
  trade?: {
    id?: string;
    ticker?: string;
    createdAt?: string;
    settledAt?: string | null;
    status?: string;
    paperTrade?: boolean;
    pnl?: number | null;
  };
};

type DumpFile = {
  fetchedAt?: string;
  projectId?: string;
  trades?: DumpTradeEnvelope[];
};

type CandleRow = {
  start: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type ChunkPnl = {
  settledTradeCount: number;
  winCount: number;
  lossCount: number;
  pnlUsd: number;
};

type ChunkRecord = {
  index: number;
  chunkStartIso: string;
  chunkEndIso: string;
  chunkStartMs: number;
  chunkEndMs: number;
  coinbaseProductId: string;
  candleCount: number;
  /** Net return over the chunk using first open and last close. */
  netReturnPct: number | null;
  /** (high-low)/open of the chunk aggregate bar. */
  rangePct: number | null;
  /** Std dev of log returns on consecutive 5m closes (dimensionless). */
  logReturnStd: number | null;
  /** |close-open| / sum_i |close_i - close_{i-1}|; undefined if path length ~ 0. */
  pathEfficiency: number | null;
  volatilityTier: "high" | "medium" | "low" | "n/a";
  regimeSummary: string;
  pnl: ChunkPnl;
};

/** Before cross-chunk volatility tertiles are applied. */
type PreChunk = Omit<ChunkRecord, "volatilityTier" | "regimeSummary">;

const CHUNK_MS = 12 * 60 * 60 * 1000;
const GRANULARITY = "FIVE_MINUTE" as const;

function resolveInPath(): string {
  const override = process.env["TRADES_DUMP_IN"]?.trim();
  const rel = override || "reports/trades-dump.json";
  return path.isAbsolute(rel) ? rel : path.resolve(process.cwd(), rel);
}

function resolveOutPath(): string {
  const override = process.env["REGIME_CHUNKS_OUT"]?.trim();
  const rel = override || "reports/regime-chunks-analysis.json";
  return path.isAbsolute(rel) ? rel : path.resolve(process.cwd(), rel);
}

function parseArgs(): { productId: string; includePaper: boolean } {
  let productId =
    process.env["REGIME_PRODUCT_ID"]?.trim() || "BTC-USD";
  let includePaper =
    process.env["INCLUDE_PAPER_TRADES"]?.toLowerCase() === "true";

  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--include-paper") includePaper = true;
    else if (a === "--product" && argv[i + 1]) {
      productId = argv[++i]!;
    }
  }
  return { productId, includePaper };
}

function isPaperTrade(row: DumpTradeEnvelope): boolean {
  const explicit = row.trade?.paperTrade;
  if (typeof explicit === "boolean") return explicit;
  return (row.classification ?? "").startsWith("paper_");
}

type TradeRow = {
  createdAtMs: number;
  settledAtMs: number | null;
  pnl: number | null;
  status: string | undefined;
};

function loadTrades(dump: DumpFile, includePaper: boolean): TradeRow[] {
  const rows: TradeRow[] = [];
  for (const env of dump.trades ?? []) {
    if (!includePaper && isPaperTrade(env)) continue;
    const t = env.trade;
    if (!t?.createdAt) continue;
    const createdMs = Date.parse(t.createdAt);
    if (!Number.isFinite(createdMs)) continue;

    let settledMs: number | null = null;
    if (t.settledAt) {
      const m = Date.parse(t.settledAt);
      if (Number.isFinite(m)) settledMs = m;
    }

    const pnl =
      typeof t.pnl === "number" && Number.isFinite(t.pnl) ? t.pnl : null;

    rows.push({
      createdAtMs: createdMs,
      settledAtMs: settledMs,
      pnl,
      status: t.status,
    });
  }
  return rows;
}

function firstTradeMs(trades: TradeRow[]): number | null {
  if (trades.length === 0) return null;
  return Math.min(...trades.map((t) => t.createdAtMs));
}

function settledPnlForChunk(
  trades: TradeRow[],
  chunkStartMs: number,
  chunkEndMs: number,
): ChunkPnl {
  let settledTradeCount = 0;
  let winCount = 0;
  let lossCount = 0;
  let pnlUsd = 0;

  for (const t of trades) {
    if (t.status !== "settled") continue;
    if (typeof t.pnl !== "number" || !Number.isFinite(t.pnl)) continue;
    const at = t.settledAtMs ?? t.createdAtMs;
    if (at < chunkStartMs || at >= chunkEndMs) continue;
    settledTradeCount += 1;
    pnlUsd += t.pnl;
    if (t.pnl > 0) winCount += 1;
    else if (t.pnl < 0) lossCount += 1;
  }

  return { settledTradeCount, winCount, lossCount, pnlUsd };
}

async function fetchCandles(
  client: CBAdvancedTradeClient,
  productId: string,
  startSec: number,
  endSec: number,
): Promise<CandleRow[]> {
  const resp = await client.getProductCandles({
    product_id: productId,
    granularity: GRANULARITY,
    start: startSec.toString(),
    end: endSec.toString(),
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
  if (!raw || raw.length === 0) return [];
  return raw
    .map((c) => ({
      start: parseInt(c.start, 10),
      open: parseFloat(c.open),
      high: parseFloat(c.high),
      low: parseFloat(c.low),
      close: parseFloat(c.close),
      volume: parseFloat(c.volume),
    }))
    .filter((c) =>
      [c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x)),
    )
    .sort((a, b) => a.start - b.start);
}

function stdSample(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((s, x) => s + x, 0) / values.length;
  const v =
    values.reduce((s, x) => s + (x - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(Math.max(v, 0));
}

function analyzeCandles(candles: CandleRow[]): Omit<
  ChunkRecord,
  | "index"
  | "chunkStartIso"
  | "chunkEndIso"
  | "chunkStartMs"
  | "chunkEndMs"
  | "coinbaseProductId"
  | "volatilityTier"
  | "regimeSummary"
  | "pnl"
> {
  if (candles.length === 0) {
    return {
      candleCount: 0,
      netReturnPct: null,
      rangePct: null,
      logReturnStd: null,
      pathEfficiency: null,
    };
  }

  const first = candles[0]!;
  const last = candles[candles.length - 1]!;
  let high = -Infinity;
  let low = Infinity;
  for (const c of candles) {
    high = Math.max(high, c.high);
    low = Math.min(low, c.low);
  }

  const open0 = first.open;
  const netReturnPct =
    open0 !== 0 ? ((last.close - open0) / open0) * 100 : null;
  const rangePct =
    open0 !== 0 ? ((high - low) / open0) * 100 : null;

  const logRets: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1]!.close;
    const curr = candles[i]!.close;
    if (prev > 0 && curr > 0) logRets.push(Math.log(curr / prev));
  }
  const logReturnStd = stdSample(logRets);

  let pathSum = 0;
  for (let i = 1; i < candles.length; i++) {
    pathSum += Math.abs(candles[i]!.close - candles[i - 1]!.close);
  }
  const netMove = Math.abs(last.close - first.open);
  const pathEfficiency =
    pathSum > 1e-12 * Math.max(1, open0)
      ? Math.min(1, netMove / pathSum)
      : null;

  return {
    candleCount: candles.length,
    netReturnPct,
    rangePct,
    logReturnStd,
    pathEfficiency,
  };
}

function assignVolatilityTiers(
  chunks: Array<{ logReturnStd: number | null }>,
): ("high" | "medium" | "low")[] {
  const vals = chunks
    .map((c) => c.logReturnStd)
    .filter((x): x is number => x !== null && x > 0);
  if (vals.length === 0) {
    return chunks.map(() => "medium");
  }
  const sorted = [...vals].sort((a, b) => a - b);
  const q = (p: number) => {
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo]!;
    const w = idx - lo;
    return sorted[lo]! * (1 - w) + sorted[hi]! * w;
  };
  const lowCut = q(1 / 3);
  const highCut = q(2 / 3);

  return chunks.map((c) => {
    const s = c.logReturnStd;
    if (s === null || s <= 0) return "medium";
    if (s < lowCut) return "low";
    if (s > highCut) return "high";
    return "medium";
  });
}

function buildRegimeSummary(
  productId: string,
  netReturnPct: number | null,
  rangePct: number | null,
  pathEfficiency: number | null,
  volTier: "high" | "medium" | "low" | "n/a",
): string {
  if (netReturnPct === null) {
    return `${productId}: no candle data`;
  }

  const dir =
    netReturnPct > 0.15 ? "up" : netReturnPct < -0.15 ? "down" : "flat";

  let structure: string;
  if (pathEfficiency === null) {
    structure = "unknown structure";
  } else if (pathEfficiency >= 0.45 && rangePct !== null && rangePct > 0.2) {
    structure = "trending";
  } else if (pathEfficiency < 0.35) {
    structure = "choppy / range-like";
  } else {
    structure = "mixed";
  }

  const retStr =
    netReturnPct >= 0 ? `+${netReturnPct.toFixed(2)}%` : `${netReturnPct.toFixed(2)}%`;
  const rangeStr =
    rangePct === null ? "n/a" : `${rangePct.toFixed(2)}%`;

  return `${productId} ${volTier} vol: ${structure}, net ${retStr}, range ${rangeStr} of spot`;
}

function rpad(s: string, width: number): string {
  const t = s.length > width ? `${s.slice(0, width - 1)}…` : s;
  return t + " ".repeat(Math.max(0, width - t.length));
}

function fmtPnlUsd(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

function formatWindowUtc(startIso: string, endIso: string): string {
  const sd = startIso.slice(0, 10);
  const ed = endIso.slice(0, 10);
  const st = startIso.slice(11, 16);
  const et = endIso.slice(11, 16);
  if (sd === ed) return `${sd} ${st}–${et}`;
  return `${sd} ${st} → ${ed} ${et}`;
}

function directionShort(netReturnPct: number | null): string {
  if (netReturnPct === null) return "—";
  if (netReturnPct > 0.15) return "up";
  if (netReturnPct < -0.15) return "down";
  return "flat";
}

function structureShort(
  pathEfficiency: number | null,
  rangePct: number | null,
): string {
  if (pathEfficiency === null) return "—";
  if (pathEfficiency >= 0.45 && rangePct !== null && rangePct > 0.2) {
    return "trend";
  }
  if (pathEfficiency < 0.35) return "chop";
  return "mix";
}

function volShort(tier: ChunkRecord["volatilityTier"]): string {
  if (tier === "high") return "HI";
  if (tier === "medium") return "MD";
  if (tier === "low") return "LO";
  return "—";
}

function printChunksTable(productId: string, chunks: ChunkRecord[]): void {
  const W_WIN = 40;
  const hdr =
    `  ${rpad("#", 4)}${rpad("Window (UTC)", W_WIN)}${rpad("Vol", 4)}` +
    `${rpad("Dir", 5)}${rpad("Shape", 6)}${rpad("Net", 8)}${rpad("Range", 8)}` +
    `${rpad("P&L", 12)}${"n"}`;
  console.log(hdr);
  console.log(`  ${"-".repeat(104)}`);

  for (const c of chunks) {
    const p = c.pnl;
    const win = formatWindowUtc(c.chunkStartIso, c.chunkEndIso);
    const net =
      c.netReturnPct === null
        ? rpad("—", 8)
        : rpad(
            `${c.netReturnPct >= 0 ? "+" : ""}${c.netReturnPct.toFixed(2)}%`,
            8,
          );
    const rng =
      c.rangePct === null ? rpad("—", 8) : rpad(`${c.rangePct.toFixed(2)}%`, 8);
    const row =
      `  ${rpad(`#${c.index}`, 4)}` +
      `${rpad(win, W_WIN)}` +
      `${rpad(volShort(c.volatilityTier), 4)}` +
      `${rpad(directionShort(c.netReturnPct), 5)}` +
      `${rpad(structureShort(c.pathEfficiency, c.rangePct), 6)}` +
      `${net}` +
      `${rng}` +
      `${rpad(fmtPnlUsd(p.pnlUsd), 12)}` +
      `${p.settledTradeCount}`;
    console.log(row);
  }
  console.log("");
  console.log(
    `  Vol: LO/MD/HI = tertiles of 5m log-return σ within this run. Shape: trend / chop / mix (path efficiency).`,
  );
  console.log(
    `  P&L: settled trades with settledAt in the window; spot is ${productId} only.`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function main(): Promise<void> {
  const { productId, includePaper } = parseArgs();
  const apiKey = process.env["COINBASE_API_KEY"]?.trim();
  const apiSecret = process.env["COINBASE_API_SECRET"]?.trim();
  if (!apiKey || !apiSecret) {
    console.error(
      "[analyze:regime:chunks] Set COINBASE_API_KEY and COINBASE_API_SECRET (Advanced Trade).",
    );
    process.exitCode = 1;
    return;
  }

  const inPath = resolveInPath();
  if (!fs.existsSync(inPath)) {
    console.error(`[analyze:regime:chunks] Missing input file: ${inPath}`);
    process.exitCode = 1;
    return;
  }

  const dump = JSON.parse(fs.readFileSync(inPath, "utf8")) as DumpFile;
  const trades = loadTrades(dump, includePaper);
  const anchor = firstTradeMs(trades);
  if (anchor === null) {
    console.error(
      "[analyze:regime:chunks] No trades found in dump (check filters / dump file).",
    );
    process.exitCode = 1;
    return;
  }

  const now = Date.now();
  const client = new CBAdvancedTradeClient({ apiKey, apiSecret });

  const chunkBounds: Array<{ start: number; end: number }> = [];
  for (let t = anchor; t < now; t += CHUNK_MS) {
    const end = Math.min(t + CHUNK_MS, now);
    chunkBounds.push({ start: t, end });
    if (end >= now) break;
  }

  const partial: Array<{ raw: PreChunk }> = [];

  for (let i = 0; i < chunkBounds.length; i++) {
    const { start, end } = chunkBounds[i]!;
    const startSec = Math.floor(start / 1000);
    const endSec = Math.floor(end / 1000);
    const candles = await fetchCandles(client, productId, startSec, endSec);
    const stats = analyzeCandles(candles);
    const pnl = settledPnlForChunk(trades, start, end);
    partial.push({
      raw: {
        index: i,
        chunkStartIso: new Date(start).toISOString(),
        chunkEndIso: new Date(end).toISOString(),
        chunkStartMs: start,
        chunkEndMs: end,
        coinbaseProductId: productId,
        ...stats,
        pnl,
      },
    });
    await sleep(150);
  }

  const tiers = assignVolatilityTiers(partial.map((p) => p.raw));

  const chunks: ChunkRecord[] = partial.map((p, i) => {
    const volTier = tiers[i] ?? "medium";
    const r = p.raw;
    const regimeSummary = buildRegimeSummary(
      productId,
      r.netReturnPct,
      r.rangePct,
      r.pathEfficiency,
      r.candleCount === 0 ? "n/a" : volTier,
    );
    return {
      ...r,
      volatilityTier: r.candleCount === 0 ? "n/a" : volTier,
      regimeSummary,
    };
  });

  const totalPnl = chunks.reduce((s, c) => s + c.pnl.pnlUsd, 0);
  const out = {
    generatedAt: new Date().toISOString(),
    tradesDumpPath: inPath,
    anchorFirstTradeIso: new Date(anchor).toISOString(),
    chunkHours: 12,
    coinbaseProductId: productId,
    includePaperTrades: includePaper,
    note:
      "P&L is summed for settled trades whose settledAt (fallback createdAt) falls in [chunkStart, chunkEnd). Spot regime uses Coinbase candles; Kalshi P&L is not asset-matched per chunk unless you trade one underlier.",
    summary: {
      chunkCount: chunks.length,
      totalPnlUsd: totalPnl,
    },
    chunks,
  };

  const outPath = resolveOutPath();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");

  console.log("");
  console.log(`[analyze:regime:chunks] Wrote ${outPath}`);
  console.log("");
  console.log("Summary");
  console.log(`  First trade:  ${out.anchorFirstTradeIso}`);
  console.log(`  Spot series:  ${productId} (5m candles)`);
  console.log(`  Windows:      ${chunks.length} × 12h from first trade`);
  console.log(`  Total P&L:    ${fmtPnlUsd(totalPnl)}  (sum of settled P&L in each window)`);
  console.log("");
  printChunksTable(productId, chunks);
}

main().catch((err) => {
  console.error("[analyze:regime:chunks]", err);
  process.exitCode = 1;
});
