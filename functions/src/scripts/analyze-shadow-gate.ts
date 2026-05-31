/**
 * Estimate dollar impact of enabling AI in-band loss blocking on historical trades.
 * Uses stored entry `aiPredWinProb` when present; skips rows without predictions.
 *
 * Run: cd functions && npm run analyze:shadow-gate
 *      npm run analyze:shadow-gate -- --since=2026-05-01
 */
import * as dotenv from "dotenv";
import * as path from "path";
import { buildAiModelConfigFromEnv } from "../config";
import { aiShadowWouldBlockEntry } from "../ml/ai-gate";
import { loadTrades } from "../persistence/firestore-persistence";
import { ensureAdminApp } from "../utils/firebase-admin-init";
import { isExternalTrade } from "../utils/trade-filters";
import type { TradeRecord } from "../types";

const FUNCTIONS_ROOT = path.resolve(__dirname, "..", "..");
dotenv.config({ path: path.join(FUNCTIONS_ROOT, ".env") });

function parseSince(argv: string[]): string | null {
  for (const a of argv) {
    if (a.startsWith("--since=")) return a.slice("--since=".length);
  }
  return null;
}

function wouldBlock(trade: TradeRecord, aiCfg: ReturnType<typeof buildAiModelConfigFromEnv>): boolean {
  const p = trade.aiPredWinProb;
  if (p == null || !Number.isFinite(p)) return false;
  return aiShadowWouldBlockEntry({
    shadowGateLoggingEnabled: true,
    blockInBandLosses: false,
    predictionPresent: true,
    p,
    lowerBound: aiCfg.confidenceLowerBound,
    upperBound: aiCfg.confidenceUpperBound,
    confidenceThreshold: aiCfg.confidenceThreshold,
  });
}

async function main(): Promise<void> {
  ensureAdminApp();
  const since = parseSince(process.argv.slice(2));
  const aiCfg = buildAiModelConfigFromEnv();

  let trades = await loadTrades();
  trades = trades.filter(
    (t) =>
      !isExternalTrade(t) &&
      t.synthetic !== true &&
      t.status === "settled" &&
      t.pnl !== null,
  );
  if (since) {
    trades = trades.filter((t) => t.createdAt >= since);
  }

  const withPred = trades.filter(
    (t) => t.aiPredWinProb != null && Number.isFinite(t.aiPredWinProb),
  );
  const blocked = withPred.filter((t) => wouldBlock(t, aiCfg));

  let fpSaved = 0;
  let fnCost = 0;
  let fpCount = 0;
  let fnCount = 0;

  for (const t of blocked) {
    const pnl = t.pnl ?? 0;
    if (pnl < 0) {
      fpSaved += Math.abs(pnl);
      fpCount++;
    } else if (pnl > 0) {
      fnCost += pnl;
      fnCount++;
    }
  }

  const net = fpSaved - fnCost;

  console.log("Shadow gate analysis (would-block in-band predicted losses)");
  console.log(`  confidenceThreshold:   ${aiCfg.confidenceThreshold}`);
  console.log(`  band:                  [${aiCfg.confidenceLowerBound}, ${aiCfg.confidenceUpperBound}]`);
  console.log(`  settled trades:        ${trades.length}`);
  console.log(`  with aiPredWinProb:    ${withPred.length}`);
  console.log(`  would-block:           ${blocked.length}`);
  console.log("");
  console.log(`  blocked FPs (losses):  ${fpCount}  $ saved:   $${fpSaved.toFixed(2)}`);
  console.log(`  blocked TPs (wins):    ${fnCount}  $ forfeited: $${fnCost.toFixed(2)}`);
  console.log(`  net shadow P&L:        ${net >= 0 ? "+" : "−"}$${Math.abs(net).toFixed(2)}`);
  console.log("");
  if (withPred.length === 0) {
    console.log(
      "No trades with stored aiPredWinProb — shadow week needs live entries with predictions.",
    );
    console.log(
      "Ensure AI_MODEL_SHADOW_GATE_LOGGING=true and AI_MODEL_BLOCK_IN_BAND_LOSSES=false during paper trading.",
    );
  } else if (net > 0) {
    console.log("Shadow window is $-positive — blocking may be worth enabling after review.");
  } else {
    console.log("Shadow window is $-negative — keep AI_MODEL_BLOCK_IN_BAND_LOSSES=false.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
