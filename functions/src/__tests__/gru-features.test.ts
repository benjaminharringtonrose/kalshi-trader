import { describe, expect, test } from "vitest";
import type { TradeRecord } from "../types";
import {
  AI_FEATURE_NAMES,
  buildSequenceDataset,
  ensureDefaultDisableFeatureGroupsEnv,
  normalizeFeatureVector,
  buildSignalFeatureVector,
  buildTradeFeatureVector,
  evaluateBinaryMetrics,
} from "../ml/gru-features";

function makeTrade(i: number, pnl: number): TradeRecord {
  const createdAt = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
  return {
    id: `t-${i}`,
    ticker: `KXBTC-${i}`,
    title: "test",
    yesOrderId: `y-${i}`,
    noOrderId: "",
    yesPrice: 0.62,
    noPrice: 0,
    yesContracts: 10,
    noContracts: 0,
    totalCost: 6.2,
    totalFees: 0.1,
    edgePct: i % 7,
    status: "settled",
    pnl,
    settledAt: createdAt,
    marketCloseAt: new Date(Date.UTC(2026, 0, 1, 2, i)).toISOString(),
    createdAt,
  };
}

describe("gru-features", () => {
  test("time group enabled in code default", () => {
    const prev = process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"];
    delete process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"];
    ensureDefaultDisableFeatureGroupsEnv();
    const hourCosIdx = AI_FEATURE_NAMES.indexOf("hourCos");
    const vec = buildTradeFeatureVector(makeTrade(0, 1));
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = "strategy,topup,time";
    const withTimeOff = buildTradeFeatureVector(makeTrade(0, 1));
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = prev;
    expect(vec[hourCosIdx]).toBe(1);
    expect(withTimeOff[hourCosIdx]).toBe(0);
  });

  test("spotentry2 features can be toggled via ablation group", () => {
    const prev = process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"];
    const trade = {
      ...makeTrade(0, 1),
      entryVolumeTrend: 1.4,
      entryAtrPct: 0.8,
      entryEmaCrossAligned: 1,
    };
    const vIdx = AI_FEATURE_NAMES.indexOf("entryVolumeTrend");
    const aIdx = AI_FEATURE_NAMES.indexOf("entryAtrPct");
    const eIdx = AI_FEATURE_NAMES.indexOf("entryEmaCrossAligned");
    expect(vIdx).toBeGreaterThan(-1);

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = "strategy,topup";
    const enabled = buildTradeFeatureVector(trade);

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] =
      "strategy,topup,spotentry2";
    const disabled = buildTradeFeatureVector(trade);

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = prev;
    expect(enabled[vIdx]).toBeGreaterThan(0);
    expect(enabled[aIdx]).toBeGreaterThan(0);
    expect(enabled[eIdx]).toBe(1);
    expect(disabled[vIdx]).toBe(0);
    expect(disabled[aIdx]).toBe(0);
    expect(disabled[eIdx]).toBe(0);
  });

  test("targetMoveZ enabled by default disable list", () => {
    const prev = process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"];
    const trade = {
      ...makeTrade(0, 1),
      entrySpotVsStrikePct: 1.2,
      entryTrendVolatility: 0.4,
    };
    const idx = AI_FEATURE_NAMES.indexOf("targetMoveZ");
    expect(idx).toBeGreaterThan(-1);

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = "strategy,topup";
    const enabled = buildTradeFeatureVector(trade)[idx]!;

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] =
      "strategy,topup,targetmovez";
    const disabled = buildTradeFeatureVector(trade)[idx]!;

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = prev;
    expect(Math.abs(enabled)).toBeGreaterThan(0);
    expect(disabled).toBe(0);
  });

  test("AI_MODEL_DISABLE_FEATURES disables a single feature while keeping vector length", () => {
    const prevGroups = process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"];
    const prevFeatures = process.env["AI_MODEL_DISABLE_FEATURES"];
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = "strategy,topup";
    process.env["AI_MODEL_DISABLE_FEATURES"] = "targetMoveZ";

    const trade = {
      ...makeTrade(1, 1),
      entrySpotVsStrikePct: 1.1,
      entryTrendVolatility: 0.35,
    };
    const idx = AI_FEATURE_NAMES.indexOf("targetMoveZ");
    const vec = buildTradeFeatureVector(trade);

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = prevGroups;
    process.env["AI_MODEL_DISABLE_FEATURES"] = prevFeatures;

    expect(vec.length).toBe(AI_FEATURE_NAMES.length);
    expect(vec[idx]).toBe(0);
  });

  test("buildSequenceDataset returns normalized train/val tensors", () => {
    const trades = Array.from({ length: 80 }, (_, i) =>
      makeTrade(i, i % 3 === 0 ? 1.5 : -0.9),
    );
    const ds = buildSequenceDataset({
      settledTrades: trades,
      sequenceLength: 8,
      validationSplit: 0.2,
    });
    expect(ds).not.toBeNull();
    expect(ds!.trainXs.length).toBeGreaterThan(0);
    expect(ds!.valXs.length).toBeGreaterThan(0);
    expect(ds!.trainXs[0]![0]!.length).toBe(ds!.featureNames.length);
    expect(ds!.normalization.stds.every((n) => Number.isFinite(n) && n > 0)).toBe(
      true,
    );
  });

  test("buildSequenceDataset returns null when sample set is too small", () => {
    const trades = Array.from({ length: 10 }, (_, i) => makeTrade(i, i % 2 ? 1 : -1));
    const ds = buildSequenceDataset({
      settledTrades: trades,
      sequenceLength: 8,
      validationSplit: 0.2,
    });
    expect(ds).toBeNull();
  });

  test("buildSequenceDataset trainInBandOnly keeps sequences with in-band stored aiPredWinProb", () => {
    const trades = Array.from({ length: 80 }, (_, i) => {
      const t = makeTrade(i, i % 3 === 0 ? 1.5 : -0.9);
      return {
        ...t,
        aiPredWinProb: i % 2 === 0 ? 0.72 : 0.2,
      };
    });
    const all = buildSequenceDataset({
      settledTrades: trades,
      sequenceLength: 8,
      validationSplit: 0.2,
    });
    const inBand = buildSequenceDataset({
      settledTrades: trades,
      sequenceLength: 8,
      validationSplit: 0.2,
      trainInBandOnly: true,
      confidenceLowerBound: 0.45,
      confidenceUpperBound: 0.95,
    });
    expect(all).not.toBeNull();
    expect(inBand).not.toBeNull();
    expect(inBand!.inBandSequenceExcludedCount).toBeGreaterThan(0);
    expect(inBand!.trainXs.length + inBand!.valXs.length).toBeLessThan(
      all!.trainXs.length + all!.valXs.length,
    );
    expect(inBand!.tradesWithStoredAiScore).toBe(80);
  });

  test("trade and signal feature vectors match AI_FEATURE_NAMES length", () => {
    const trade = makeTrade(0, 1);
    const tv = buildTradeFeatureVector({
      ...trade,
      sizingStrength: 0.7,
      entryTrendUpStrength: 0.7,
      entryTrendDownStrength: 0.2,
    });
    expect(tv.length).toBe(AI_FEATURE_NAMES.length);
    const sv = buildSignalFeatureVector({
      signal: {
        ticker: "KXBTC-1",
        title: "test",
        bestYesBidPrice: 0.55,
        bestNoBidPrice: 0.45,
        impliedYesAsk: 0.58,
        impliedNoAsk: 0.42,
        takerFeeYes: 0.01,
        takerFeeNo: 0.01,
        totalCostPerContract: 0.59,
        edgePct: 3,
        yesDepth: 10,
        noDepth: 10,
        volume: 10000,
        detectedAt: new Date().toISOString(),
        side: "yes",
        sizingStrength: 0.65,
        entryTrendUpStrength: 0.65,
        entryTrendDownStrength: 0.15,
      },
      contracts: 10,
      totalCost: 5.9,
      createdAtIso: new Date().toISOString(),
    });
    expect(sv.length).toBe(AI_FEATURE_NAMES.length);
  });

  test("normalizeFeatureVector handles constant columns safely", () => {
    const row = buildSignalFeatureVector({
      signal: {
        ticker: "KXBTC-1",
        title: "test",
        bestYesBidPrice: 0.55,
        bestNoBidPrice: 0.45,
        impliedYesAsk: 0.58,
        impliedNoAsk: 0.42,
        takerFeeYes: 0.01,
        takerFeeNo: 0.01,
        totalCostPerContract: 0.59,
        edgePct: 3,
        yesDepth: 10,
        noDepth: 10,
        volume: 10000,
        detectedAt: new Date().toISOString(),
        side: "yes",
      },
      contracts: 10,
      totalCost: 5.9,
      createdAtIso: new Date().toISOString(),
    });
    const normalized = normalizeFeatureVector(row, {
      means: row.map(() => 1),
      stds: row.map(() => 0),
    });
    expect(normalized.every((n) => Number.isFinite(n))).toBe(true);
  });

  test("spotentry group toggles entryRsi, entrySpotMomentumPct, nearStrikeFlag", () => {
    const prev = process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"];
    const trade = {
      ...makeTrade(0, 1),
      entrySpotVsStrikePct: 0.2,
      entryRsi: 72,
      entrySpotMomentumPct: -0.4,
    };
    const rsiIdx = AI_FEATURE_NAMES.indexOf("entryRsi");
    const momIdx = AI_FEATURE_NAMES.indexOf("entrySpotMomentumPct");
    const nearIdx = AI_FEATURE_NAMES.indexOf("nearStrikeFlag");
    expect(rsiIdx).toBeGreaterThan(-1);
    expect(momIdx).toBeGreaterThan(-1);
    expect(nearIdx).toBeGreaterThan(-1);

    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = "strategy,topup";
    const enabled = buildTradeFeatureVector(trade);
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] =
      "strategy,topup,spotentry";
    const disabled = buildTradeFeatureVector(trade);
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] = prev;

    expect(enabled[rsiIdx]).toBe(72);
    expect(enabled[momIdx]).toBe(-0.4);
    expect(enabled[nearIdx]).toBe(1);
    expect(disabled[rsiIdx]).toBe(0);
    expect(disabled[momIdx]).toBe(0);
    expect(disabled[nearIdx]).toBe(0);
  });

  test("evaluateBinaryMetrics computes expected values", () => {
    const metrics = evaluateBinaryMetrics([0.9, 0.7, 0.4, 0.1], [1, 1, 0, 0], 0.5);
    expect(metrics.accuracy).toBe(1);
    expect(metrics.precision).toBe(1);
    expect(metrics.recall).toBe(1);
    expect(metrics.auc).toBeGreaterThan(0.9);
  });
});
