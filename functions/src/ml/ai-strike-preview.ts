import type { Signal, TradeRecord } from "../types";
import { config, applyRiskOverrides } from "../config";
import {
  loadConfigOverrides,
  loadTradeTailForAiSequence,
} from "../persistence/firestore-persistence";
import { CoinbaseService } from "../services/coinbase-service";
import { predictTradeOutcome, type TradeAiPrediction } from "./lstm-inference";

function parseStrikeUsdFromTitle(title: string): number | null {
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1]!.replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

function kalshiAssetPrefix(ticker: string): string {
  const first = ticker.split("-")[0] ?? ticker;
  return first.replace(/\d+[Mm]$/, "") || first;
}

export type AiStrikePreviewSuccess = {
  ok: true;
  strikePrice: number;
  spotPrice: number;
  entrySpotVsStrikePct: number;
  spotFetchedAt: string;
  sequenceTradesUsed: number;
  sequenceLengthRequired: number;
  prediction: TradeAiPrediction;
  confidenceThreshold: number;
  confidenceLowerBound: number;
  confidenceUpperBound: number;
};

export type AiStrikePreviewFailure = {
  ok: false;
  error: string;
};

export type AiStrikePreviewResult = AiStrikePreviewSuccess | AiStrikePreviewFailure;

/**
 * Run the same LSTM path as live `predictTradeOutcome`, but recompute
 * `entrySpotVsStrikePct` from **current Coinbase spot** and the market strike
 * (parsed from title unless overridden).
 */
export async function previewAiAtCurrentStrike(args: {
  signal: Signal;
  strikeOverride?: number;
}): Promise<AiStrikePreviewResult> {
  const { signal, strikeOverride } = args;

  const overrides = await loadConfigOverrides();
  applyRiskOverrides(overrides);

  if (signal.side !== "yes" && signal.side !== "no") {
    return { ok: false, error: "Signal must have side 'yes' or 'no'." };
  }

  const strikePrice =
    strikeOverride !== undefined && Number.isFinite(strikeOverride) && strikeOverride > 0
      ? strikeOverride
      : parseStrikeUsdFromTitle(signal.title);
  if (strikePrice === null || strikePrice <= 0) {
    return {
      ok: false,
      error:
        "Could not parse strike from signal title. Pass strikeOverride (USD) or use a market title that includes $strike.",
    };
  }

  if (!config.coinbase.enabled) {
    return {
      ok: false,
      error: "Coinbase is disabled in config; cannot fetch spot for strike distance.",
    };
  }

  const prefix = kalshiAssetPrefix(signal.ticker);
  const coinbase = new CoinbaseService();
  const spotMap = await coinbase.buildSpotDataMap([prefix]);
  const spot = spotMap.get(prefix);
  if (!spot) {
    return {
      ok: false,
      error: `No Coinbase spot for prefix ${prefix}. Check API keys and asset mapping.`,
    };
  }

  const entrySpotVsStrikePct =
    ((spot.spotPrice - strikePrice) / strikePrice) * 100;

  const hydrated: Signal = {
    ...signal,
    entrySpotVsStrikePct,
    detectedAt: new Date().toISOString(),
  };

  const side = signal.side;
  const buyPrice =
    side === "yes" ? signal.impliedYesAsk : signal.impliedNoAsk;
  if (!(buyPrice > 0)) {
    return { ok: false, error: "Invalid implied ask on signal for chosen side." };
  }
  const contracts = Math.max(
    1,
    Math.floor(signal.suggestedPositionSize ?? config.momentum.minPositionSize),
  );
  const feePer =
    side === "yes" ? signal.takerFeeYes : signal.takerFeeNo;
  const totalCost = contracts * buyPrice + contracts * feePer;

  const recentTrades = await loadTradeTailForAiSequence(
    Math.max(0, config.aiModel.sequenceLength - 1),
  );
  const createdAtIso = hydrated.detectedAt;

  const prediction = await predictTradeOutcome({
    signal: hydrated,
    recentTrades,
    totalCost,
    contracts,
    createdAtIso,
  });

  if (!prediction) {
    return {
      ok: false,
      error:
        "Model inference returned null (missing model, short sequence, or load error). Check aiModel status and settled trade history length vs sequenceLength.",
    };
  }

  const sorted = [...recentTrades]
    .filter((t) => !!t.createdAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const seqTradesUsed = Math.min(
    sorted.length,
    Math.max(0, config.aiModel.sequenceLength - 1),
  );

  return {
    ok: true,
    strikePrice,
    spotPrice: spot.spotPrice,
    entrySpotVsStrikePct,
    spotFetchedAt: new Date(spot.fetchedAt).toISOString(),
    sequenceTradesUsed: seqTradesUsed,
    sequenceLengthRequired: config.aiModel.sequenceLength,
    prediction,
    confidenceThreshold: config.aiModel.confidenceThreshold,
    confidenceLowerBound: config.aiModel.confidenceLowerBound,
    confidenceUpperBound: config.aiModel.confidenceUpperBound,
  };
}
