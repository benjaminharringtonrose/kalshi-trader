import type { Signal, TradeRecord } from "../types";
import { isProbInAiGateBand } from "./ai-gate";
import {
  blockEntryLabelOptionsFromEnv,
  parseGruLabelMode,
  sequenceWinLabel,
  type GruLabelMode,
} from "./gru-labels";
import {
  brierScore as calcBrierScore,
  prAucLoss as calcPrAucLoss,
  specificity as calcSpecificity,
  confusionAtThreshold,
  balancedAccuracy as calcBalancedAccuracy,
} from "./loss-metrics";

/** Lean GRU schema (34 features): raw Kalshi/spot + time-of-week; no redundant buckets/proxies. */
export const AI_FEATURE_NAMES = [
  "edgePct",
  "totalCost",
  "isYesSide",
  "isNoSide",
  "minutesToClose",
  "directionalSpreadAtEntry",
  "entryTrendDisplacement",
  "entryTrendVolatility",
  "directionalSpotVsStrikePct",
  "isMarketBtc",
  "isMarketEth",
  "isMarketSol",
  "isMarketXrp",
  "isMarketDoge",
  "isMarketBnb",
  "isMarketHype",
  "isMarketOther",
  "isStrategyDirectional",
  "isStrategyMomentum",
  "entryDepthImbalance",
  "entryLogDirectionalDepth",
  "entryLogVolume",
  "hourSin",
  "hourCos",
  "dowSin",
  "dowCos",
  "isTopUp",
  /** Chosen-leg trend score (0–1); same semantics as `Signal.sizingStrength` / persisted `TradeRecord.sizingStrength`. */
  "trendChosenStrength",
  /** Fees divided by total entry notional (cost); comparable train vs inference. */
  "feeToNotionalRatio",
  /** Coinbase RSI (0–100) at entry. */
  "entryRsi",
  /** Side-aligned Coinbase spot momentum % (recent 1m window). */
  "entrySpotMomentumPct",
  /** Recent vs prior 3-candle volume ratio at entry. */
  "entryVolumeTrend",
  /** ATR / spot × 100 at entry. */
  "entryAtrPct",
  /** 1 when EMA5/EMA9 micro-trend aligns with chosen side. */
  "entryEmaCrossAligned",
] as const;

export type AiFeatureName = (typeof AI_FEATURE_NAMES)[number];

export interface AiFeatureNormalization {
  means: number[];
  stds: number[];
}

export interface AiSequenceDataset {
  featureNames: readonly AiFeatureName[];
  sequenceLength: number;
  trainXs: number[][][];
  trainYs: number[];
  trainPnls: number[];
  valXs: number[][][];
  valYs: number[];
  valPnls: number[];
  settledTradesUsed: number;
  deadzoneExcludedCount: number;
  /** Profitable trades relabeled to loss under `block_entry` label mode. */
  blockLabelWinToLossCount: number;
  /** Sequences dropped when `trainInBandOnly` (endpoint trade outside gate band or missing `aiPredWinProb`). */
  inBandSequenceExcludedCount: number;
  /** Settled trades with a stored entry `aiPredWinProb` (before sequence construction). */
  tradesWithStoredAiScore: number;
  classBalanceWinRate: number;
  normalization: AiFeatureNormalization;
}

export type AblationGroup =
  | "market"
  | "strategy"
  | "microstructure"
  | "time"
  | "topup"
  /** Chosen-leg trend score and fee/notional ratio. */
  | "conviction"
  /** Coinbase RSI and side-aligned spot momentum at entry. */
  | "spotentry"
  /** Volume trend, ATR%, EMA cross alignment at entry. */
  | "spotentry2";

type FeatureToggleGroup = AblationGroup | "core";

/**
 * Default disabled groups only. **`conviction` and `spotentry2` are omitted** so trend-strength,
 * fee/notional, and extended spot features stay on unless you add them to
 * `AI_MODEL_DISABLE_FEATURE_GROUPS`.
 */
export const DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS = "strategy,topup";
export const DEFAULT_AI_MODEL_DISABLE_FEATURES = "edgePct";

const ABLATION_GROUP_IDS: readonly AblationGroup[] = [
  "market",
  "strategy",
  "microstructure",
  "time",
  "topup",
  "conviction",
  "spotentry",
  "spotentry2",
];

const AI_FEATURE_GROUP_BY_INDEX: readonly FeatureToggleGroup[] = [
  "core", // edgePct
  "core", // totalCost
  "core", // isYesSide
  "core", // isNoSide
  "core", // minutesToClose
  "core", // directionalSpreadAtEntry
  "core", // entryTrendDisplacement
  "core", // entryTrendVolatility
  "core", // directionalSpotVsStrikePct
  "market", // isMarketBtc
  "market", // isMarketEth
  "market", // isMarketSol
  "market", // isMarketXrp
  "market", // isMarketDoge
  "market", // isMarketBnb
  "market", // isMarketHype
  "market", // isMarketOther
  "strategy", // isStrategyDirectional
  "strategy", // isStrategyMomentum
  "microstructure", // entryDepthImbalance
  "microstructure", // entryLogDirectionalDepth
  "microstructure", // entryLogVolume
  "time", // hourSin
  "time", // hourCos
  "time", // dowSin
  "time", // dowCos
  "topup", // isTopUp
  "conviction", // trendChosenStrength
  "conviction", // feeToNotionalRatio
  "spotentry", // entryRsi
  "spotentry", // entrySpotMomentumPct
  "spotentry2", // entryVolumeTrend
  "spotentry2", // entryAtrPct
  "spotentry2", // entryEmaCrossAligned
];

/** Near-strike threshold (% points) for block-entry labels (not a model feature). */
export const NEAR_STRIKE_PCT_THRESHOLD = 0.25;

export const AI_FEATURE_GROUPS: Record<AiFeatureName, FeatureToggleGroup> =
  AI_FEATURE_NAMES.reduce(
    (acc, name, i) => {
      acc[name] = AI_FEATURE_GROUP_BY_INDEX[i]!;
      return acc;
    },
    {} as Record<AiFeatureName, FeatureToggleGroup>,
  );

function parseDisabledFeatureGroups(
  raw: string | undefined,
): Set<AblationGroup> {
  const s = raw ?? DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS;
  return new Set(
    s
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter((x): x is AblationGroup =>
        (ABLATION_GROUP_IDS as readonly string[]).includes(x),
      ),
  );
}

/** Re-reads `process.env` each call so training can set env before building sequences. */
export function getDisabledFeatureGroups(): Set<AblationGroup> {
  return parseDisabledFeatureGroups(
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"],
  );
}

function parseDisabledFeatures(raw: string | undefined): Set<AiFeatureName> {
  const s = raw ?? DEFAULT_AI_MODEL_DISABLE_FEATURES;
  if (!s) return new Set();
  const valid = new Set<string>(AI_FEATURE_NAMES as readonly string[]);
  return new Set(
    s
      .split(",")
      .map((x) => x.trim())
      .filter((x): x is AiFeatureName => valid.has(x)),
  );
}

/** Re-reads `process.env` each call so scripts can toggle features per run. */
export function getDisabledFeatures(): Set<AiFeatureName> {
  return parseDisabledFeatures(process.env["AI_MODEL_DISABLE_FEATURES"]);
}

/** Repo default disabled groups (not `process.env`). */
export function getDefaultDisabledFeatureGroups(): Set<AblationGroup> {
  return parseDisabledFeatureGroups(DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS);
}

/** Repo default individually disabled features (not `process.env`). */
export function getDefaultDisabledFeatures(): Set<AiFeatureName> {
  return parseDisabledFeatures(DEFAULT_AI_MODEL_DISABLE_FEATURES);
}

/** Whether a feature is on under explicit group + per-feature disable lists. */
export function isFeatureEnabledUnderToggles(
  feature: AiFeatureName,
  disabledGroups: Set<AblationGroup>,
  disabledFeatures: Set<AiFeatureName>,
): boolean {
  if (disabledFeatures.has(feature)) return false;
  const group = AI_FEATURE_GROUPS[feature];
  if (group !== "core" && disabledGroups.has(group)) return false;
  return true;
}

/** If unset, pin env to the repo default (conviction features on). */
export function ensureDefaultDisableFeatureGroupsEnv(): void {
  if (process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] === undefined) {
    process.env["AI_MODEL_DISABLE_FEATURE_GROUPS"] =
      DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS;
  }
  if (process.env["AI_MODEL_DISABLE_FEATURES"] === undefined) {
    process.env["AI_MODEL_DISABLE_FEATURES"] =
      DEFAULT_AI_MODEL_DISABLE_FEATURES;
  }
}

function groupEnabled(group: AblationGroup): boolean {
  return !getDisabledFeatureGroups().has(group);
}

function toMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function clampFinite(n: number, fallback = 0): number {
  if (!Number.isFinite(n)) return fallback;
  return n;
}

function feeToNotionalRatio(fees: number, notional: number): number {
  return clampFinite(fees / Math.max(notional, 1e-6), 0);
}

function sideFlags(
  yesContracts: number,
  noContracts: number,
): {
  isYes: number;
  isNo: number;
} {
  if (yesContracts > 0 && noContracts <= 0) return { isYes: 1, isNo: 0 };
  if (noContracts > 0 && yesContracts <= 0) return { isYes: 0, isNo: 1 };
  return { isYes: 0, isNo: 0 };
}

function timeFeatures(createdAt: string): {
  hourSin: number;
  hourCos: number;
  dowSin: number;
  dowCos: number;
} {
  const ms = toMs(createdAt);
  if (ms === null) {
    return { hourSin: 0, hourCos: 1, dowSin: 0, dowCos: 1 };
  }
  const d = new Date(ms);
  const hour = d.getUTCHours();
  const dow = d.getUTCDay();
  const hourTheta = (2 * Math.PI * hour) / 24;
  const dowTheta = (2 * Math.PI * dow) / 7;
  return {
    hourSin: Math.sin(hourTheta),
    hourCos: Math.cos(hourTheta),
    dowSin: Math.sin(dowTheta),
    dowCos: Math.cos(dowTheta),
  };
}

function minutesToClose(
  createdAt: string,
  marketCloseAt: string | null,
): number {
  const createdMs = toMs(createdAt);
  const closeMs = toMs(marketCloseAt);
  if (createdMs === null || closeMs === null) return 0;
  const m = (closeMs - createdMs) / 60_000;
  return Math.max(-120, Math.min(720, clampFinite(m, 0)));
}

function isTopUp(entryReason: string | undefined): number {
  return entryReason?.toLowerCase().includes("top-up") ? 1 : 0;
}

function directionalSpotVsStrikePct(
  raw: number | undefined,
  isYesSide: number,
): number {
  if (!Number.isFinite(raw)) return 0;
  return isYesSide ? (raw as number) : -(raw as number);
}

function directionalEntrySpotMomentumPct(
  raw: number | undefined,
  isYesSide: number,
): number {
  if (!Number.isFinite(raw)) return 0;
  return isYesSide ? (raw as number) : -(raw as number);
}

function marketFlags(ticker: string): {
  isBtc: number;
  isEth: number;
  isSol: number;
  isXrp: number;
  isDoge: number;
  isBnb: number;
  isHype: number;
  isOther: number;
} {
  const isBtc = ticker.startsWith("KXBTC") ? 1 : 0;
  const isEth = ticker.startsWith("KXETH") ? 1 : 0;
  const isSol = ticker.startsWith("KXSOL") ? 1 : 0;
  const isXrp = ticker.startsWith("KXXRP") ? 1 : 0;
  const isDoge = ticker.startsWith("KXDOGE") ? 1 : 0;
  const isBnb = ticker.startsWith("KXBNB") ? 1 : 0;
  const isHype = ticker.startsWith("KXHYPE") ? 1 : 0;
  const isOther =
    isBtc || isEth || isSol || isXrp || isDoge || isBnb || isHype ? 0 : 1;
  return { isBtc, isEth, isSol, isXrp, isDoge, isBnb, isHype, isOther };
}

function strategyFlags(
  strategy: string | undefined,
  entryReason: string | undefined,
): { isDirectional: number; isMomentum: number } {
  const text = `${strategy ?? ""} ${entryReason ?? ""}`.toLowerCase();
  return {
    isDirectional: text.includes("directional") ? 1 : 0,
    isMomentum: text.includes("momentum") ? 1 : 0,
  };
}

function depthImbalance(yesDepth: number, noDepth: number): number {
  const y = Math.max(0, clampFinite(yesDepth, 0));
  const n = Math.max(0, clampFinite(noDepth, 0));
  const denom = y + n;
  if (denom <= 0) return 0;
  return (y - n) / denom;
}

function directionalDepth(
  yesDepth: number,
  noDepth: number,
  isYesSide: number,
): number {
  if (isYesSide) return Math.max(0, clampFinite(yesDepth, 0));
  return Math.max(0, clampFinite(noDepth, 0));
}

function log1pNonNegative(n: number | undefined): number {
  return Math.log1p(Math.max(0, clampFinite(n ?? 0, 0)));
}

function directionalSpreadFromSignal(
  signal: Signal,
  side: { isYes: number; isNo: number },
): number {
  if (Number.isFinite(signal.directionalSpreadAtEntry)) {
    return signal.directionalSpreadAtEntry as number;
  }
  if (side.isYes) return signal.impliedYesAsk - signal.bestYesBidPrice;
  if (side.isNo) return signal.impliedNoAsk - signal.bestNoBidPrice;
  return 0;
}

export function buildTradeFeatureVector(trade: TradeRecord): number[] {
  const side = sideFlags(trade.yesContracts, trade.noContracts);
  const t = timeFeatures(trade.createdAt);
  const m = minutesToClose(trade.createdAt, trade.marketCloseAt);
  const market = marketFlags(trade.ticker);
  const strategy = strategyFlags(trade.strategy, trade.entryReason);
  const entryDepthImbalance = depthImbalance(
    trade.yesDepthAtEntry ?? 0,
    trade.noDepthAtEntry ?? 0,
  );
  const entryLogDirectionalDepth = log1pNonNegative(
    directionalDepth(
      trade.yesDepthAtEntry ?? 0,
      trade.noDepthAtEntry ?? 0,
      side.isYes,
    ),
  );
  const entryLogVolume = log1pNonNegative(trade.volumeAtEntry ?? 0);
  const directionalSpread = clampFinite(trade.directionalSpreadAtEntry ?? 0, 0);
  const trendDisplacement = clampFinite(trade.entryTrendDisplacement ?? 0, 0);
  const trendVolatility = clampFinite(trade.entryTrendVolatility ?? 0, 0);
  const directionalDistanceToTarget = directionalSpotVsStrikePct(
    trade.entrySpotVsStrikePct,
    side.isYes,
  );
  const marketEnabled = groupEnabled("market");
  const strategyEnabled = groupEnabled("strategy");
  const microEnabled = groupEnabled("microstructure");
  const timeEnabled = groupEnabled("time");
  const topupEnabled = groupEnabled("topup");
  const convictionEnabled = groupEnabled("conviction");
  const spotEntryEnabled = groupEnabled("spotentry");
  const spotEntry2Enabled = groupEnabled("spotentry2");
  const vector = [
    clampFinite(trade.edgePct, 0),
    clampFinite(trade.totalCost, 0),
    side.isYes,
    side.isNo,
    m,
    directionalSpread,
    trendDisplacement,
    trendVolatility,
    directionalDistanceToTarget,
    marketEnabled ? market.isBtc : 0,
    marketEnabled ? market.isEth : 0,
    marketEnabled ? market.isSol : 0,
    marketEnabled ? market.isXrp : 0,
    marketEnabled ? market.isDoge : 0,
    marketEnabled ? market.isBnb : 0,
    marketEnabled ? market.isHype : 0,
    marketEnabled ? market.isOther : 0,
    strategyEnabled ? strategy.isDirectional : 0,
    strategyEnabled ? strategy.isMomentum : 0,
    microEnabled ? entryDepthImbalance : 0,
    microEnabled ? entryLogDirectionalDepth : 0,
    microEnabled ? entryLogVolume : 0,
    timeEnabled ? t.hourSin : 0,
    timeEnabled ? t.hourCos : 0,
    timeEnabled ? t.dowSin : 0,
    timeEnabled ? t.dowCos : 0,
    topupEnabled ? isTopUp(trade.entryReason) : 0,
    convictionEnabled ? clampFinite(trade.sizingStrength ?? 0, 0) : 0,
    convictionEnabled
      ? feeToNotionalRatio(trade.totalFees, trade.totalCost)
      : 0,
    spotEntryEnabled ? clampFinite(trade.entryRsi ?? 0, 0) : 0,
    spotEntryEnabled
      ? directionalEntrySpotMomentumPct(trade.entrySpotMomentumPct, side.isYes)
      : 0,
    spotEntry2Enabled ? clampFinite(trade.entryVolumeTrend ?? 0, 0) : 0,
    spotEntry2Enabled ? clampFinite(trade.entryAtrPct ?? 0, 0) : 0,
    spotEntry2Enabled ? clampFinite(trade.entryEmaCrossAligned ?? 0, 0) : 0,
  ];
  const disabledFeatures = getDisabledFeatures();
  if (disabledFeatures.size === 0) return vector;
  return vector.map((v, i) =>
    disabledFeatures.has(AI_FEATURE_NAMES[i]!) ? 0 : v,
  );
}

export function buildSignalFeatureVector(args: {
  signal: Signal;
  totalCost: number;
  contracts: number;
  createdAtIso: string;
}): number[] {
  const { signal, totalCost, contracts, createdAtIso } = args;
  const side =
    signal.side === "yes" ? { isYes: 1, isNo: 0 } : { isYes: 0, isNo: 1 };
  const t = timeFeatures(createdAtIso);
  const market = marketFlags(signal.ticker);
  const strategy = strategyFlags(signal.strategy, signal.entryReason);
  const feeEstimate =
    contracts * (side.isYes ? signal.takerFeeYes : signal.takerFeeNo);
  const m = minutesToClose(createdAtIso, signal.marketCloseAt ?? null);
  const entryDepthImbalance = depthImbalance(signal.yesDepth, signal.noDepth);
  const entryLogDirectionalDepth = log1pNonNegative(
    directionalDepth(signal.yesDepth, signal.noDepth, side.isYes),
  );
  const entryLogVolume = log1pNonNegative(signal.volume);
  const directionalSpread = clampFinite(
    directionalSpreadFromSignal(signal, side),
    0,
  );
  const trendDisplacement = clampFinite(signal.entryTrendDisplacement ?? 0, 0);
  const trendVolatility = clampFinite(signal.entryTrendVolatility ?? 0, 0);
  const directionalDistanceToTarget = directionalSpotVsStrikePct(
    signal.entrySpotVsStrikePct,
    side.isYes,
  );
  const marketEnabled = groupEnabled("market");
  const strategyEnabled = groupEnabled("strategy");
  const microEnabled = groupEnabled("microstructure");
  const timeEnabled = groupEnabled("time");
  const topupEnabled = groupEnabled("topup");
  const convictionEnabled = groupEnabled("conviction");
  const spotEntryEnabled = groupEnabled("spotentry");
  const spotEntry2Enabled = groupEnabled("spotentry2");
  const vector = [
    clampFinite(signal.edgePct, 0),
    clampFinite(totalCost, 0),
    side.isYes,
    side.isNo,
    m,
    directionalSpread,
    trendDisplacement,
    trendVolatility,
    directionalDistanceToTarget,
    marketEnabled ? market.isBtc : 0,
    marketEnabled ? market.isEth : 0,
    marketEnabled ? market.isSol : 0,
    marketEnabled ? market.isXrp : 0,
    marketEnabled ? market.isDoge : 0,
    marketEnabled ? market.isBnb : 0,
    marketEnabled ? market.isHype : 0,
    marketEnabled ? market.isOther : 0,
    strategyEnabled ? strategy.isDirectional : 0,
    strategyEnabled ? strategy.isMomentum : 0,
    microEnabled ? entryDepthImbalance : 0,
    microEnabled ? entryLogDirectionalDepth : 0,
    microEnabled ? entryLogVolume : 0,
    timeEnabled ? t.hourSin : 0,
    timeEnabled ? t.hourCos : 0,
    timeEnabled ? t.dowSin : 0,
    timeEnabled ? t.dowCos : 0,
    topupEnabled ? isTopUp(signal.entryReason) : 0,
    convictionEnabled ? clampFinite(signal.sizingStrength ?? 0, 0) : 0,
    convictionEnabled ? feeToNotionalRatio(feeEstimate, totalCost) : 0,
    spotEntryEnabled ? clampFinite(signal.entryRsi ?? 0, 0) : 0,
    spotEntryEnabled
      ? directionalEntrySpotMomentumPct(signal.entrySpotMomentumPct, side.isYes)
      : 0,
    spotEntry2Enabled ? clampFinite(signal.entryVolumeTrend ?? 0, 0) : 0,
    spotEntry2Enabled ? clampFinite(signal.entryAtrPct ?? 0, 0) : 0,
    spotEntry2Enabled ? clampFinite(signal.entryEmaCrossAligned ?? 0, 0) : 0,
  ];
  const disabledFeatures = getDisabledFeatures();
  if (disabledFeatures.size === 0) return vector;
  return vector.map((v, i) =>
    disabledFeatures.has(AI_FEATURE_NAMES[i]!) ? 0 : v,
  );
}

function deriveNormalization(sequences: number[][][]): AiFeatureNormalization {
  const featureCount = AI_FEATURE_NAMES.length;
  const sums = new Array<number>(featureCount).fill(0);
  const sqSums = new Array<number>(featureCount).fill(0);
  let count = 0;
  for (const seq of sequences) {
    for (const row of seq) {
      for (let i = 0; i < featureCount; i++) {
        const v = row[i] ?? 0;
        sums[i] += v;
        sqSums[i] += v * v;
      }
      count++;
    }
  }
  const means = sums.map((s) => (count > 0 ? s / count : 0));
  const stds = sqSums.map((ss, i) => {
    if (count <= 1) return 1;
    const variance = Math.max(0, ss / count - means[i]! * means[i]!);
    return variance > 1e-10 ? Math.sqrt(variance) : 1;
  });
  return { means, stds };
}

export function applyNormalization(
  sequences: number[][][],
  normalization: AiFeatureNormalization,
): number[][][] {
  return sequences.map((seq) =>
    seq.map((row) =>
      row.map((v, i) => {
        const mean = normalization.means[i] ?? 0;
        const std = normalization.stds[i] ?? 1;
        return (v - mean) / (std || 1);
      }),
    ),
  );
}

export function normalizeFeatureVector(
  row: number[],
  normalization: AiFeatureNormalization,
): number[] {
  return row.map((v, i) => {
    const mean = normalization.means[i] ?? 0;
    const std = normalization.stds[i] ?? 1;
    return (v - mean) / (std || 1);
  });
}

export function buildSequenceDataset(args: {
  settledTrades: TradeRecord[];
  sequenceLength: number;
  validationSplit: number;
  labelDeadzonePnl?: number;
  /** Keep only sequences whose label trade had entry `aiPredWinProb` in [lower, upper]. */
  trainInBandOnly?: boolean;
  confidenceLowerBound?: number;
  confidenceUpperBound?: number;
  /** Replayed or stored entry probabilities keyed by trade id. */
  entryWinProbByTradeId?: Map<string, number>;
  labelMode?: GruLabelMode;
}): AiSequenceDataset | null {
  const { sequenceLength } = args;
  const deadzone = Math.max(0, args.labelDeadzonePnl ?? 0);
  const trainInBandOnly = args.trainInBandOnly === true;
  const labelMode = args.labelMode ?? parseGruLabelMode(process.env["AI_MODEL_LABEL_MODE"]);
  const blockEntryOpts = blockEntryLabelOptionsFromEnv();
  const lowerBound = args.confidenceLowerBound ?? 0.45;
  const upperBound = args.confidenceUpperBound ?? 0.95;
  const settled = args.settledTrades
    .filter((t) => t.status === "settled" && t.pnl !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (settled.length < sequenceLength + 10) return null;

  const tradesWithStoredAiScore = settled.filter(
    (t) => t.aiPredWinProb != null && Number.isFinite(t.aiPredWinProb),
  ).length;

  let blockLabelWinToLossCount = 0;
  const rows = settled
    .filter((trade) => Math.abs(trade.pnl ?? 0) >= deadzone)
    .map((trade) => {
      const pnl = trade.pnl ?? 0;
      const settlementY = pnl > 0 ? 1 : 0;
      const y = sequenceWinLabel({
        trade,
        pnl,
        labelMode,
        blockEntryOpts,
      });
      if (labelMode === "block_entry" && settlementY === 1 && y === 0) {
        blockLabelWinToLossCount++;
      }
      return {
        trade,
        x: buildTradeFeatureVector(trade),
        y,
        pnl,
      };
    });
  const deadzoneExcludedCount = settled.length - rows.length;

  const xs: number[][][] = [];
  const ys: number[] = [];
  const pnls: number[] = [];
  const entryProbAt = (trade: TradeRecord): number | null | undefined =>
    args.entryWinProbByTradeId?.get(trade.id) ?? trade.aiPredWinProb;

  let inBandSequenceExcludedCount = 0;
  for (let i = sequenceLength - 1; i < rows.length; i++) {
    if (
      trainInBandOnly &&
      !isProbInAiGateBand(entryProbAt(rows[i]!.trade), lowerBound, upperBound)
    ) {
      inBandSequenceExcludedCount++;
      continue;
    }
    const seq: number[][] = [];
    for (let j = i - sequenceLength + 1; j <= i; j++) {
      seq.push(rows[j]!.x);
    }
    xs.push(seq);
    ys.push(rows[i]!.y);
    pnls.push(rows[i]!.pnl);
  }
  if (xs.length < 20) return null;

  const splitIdx = Math.max(
    1,
    Math.min(xs.length - 1, Math.floor(xs.length * (1 - args.validationSplit))),
  );
  const trainXsRaw = xs.slice(0, splitIdx);
  const trainYs = ys.slice(0, splitIdx);
  const trainPnls = pnls.slice(0, splitIdx);
  const valXsRaw = xs.slice(splitIdx);
  const valYs = ys.slice(splitIdx);
  const valPnls = pnls.slice(splitIdx);
  if (trainXsRaw.length === 0 || valXsRaw.length === 0) return null;

  const normalization = deriveNormalization(trainXsRaw);
  const trainXs = applyNormalization(trainXsRaw, normalization);
  const valXs = applyNormalization(valXsRaw, normalization);
  const classBalanceWinRate = ys.reduce((s, y) => s + y, 0) / ys.length;

  return {
    featureNames: AI_FEATURE_NAMES,
    sequenceLength,
    trainXs,
    trainYs,
    trainPnls,
    valXs,
    valYs,
    valPnls,
    settledTradesUsed: settled.length,
    deadzoneExcludedCount,
    blockLabelWinToLossCount,
    inBandSequenceExcludedCount,
    tradesWithStoredAiScore,
    classBalanceWinRate,
    normalization,
  };
}

export interface BinaryEvalMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  specificity: number;
  balancedAccuracy: number;
  brier: number;
  prAucLoss: number;
  auc: number;
}

export function evaluateBinaryMetrics(
  probs: number[],
  labels: number[],
  threshold = 0.5,
): BinaryEvalMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < probs.length; i++) {
    const pred = probs[i]! >= threshold ? 1 : 0;
    const label = labels[i]!;
    if (pred === 1 && label === 1) tp++;
    else if (pred === 1 && label === 0) fp++;
    else if (pred === 0 && label === 0) tn++;
    else fn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const accuracy = probs.length > 0 ? (tp + tn) / probs.length : 0;
  const confusion = confusionAtThreshold(probs, labels, threshold);
  const specificity = calcSpecificity(confusion);
  const balancedAccuracy = calcBalancedAccuracy(confusion);
  const brier = calcBrierScore(probs, labels);
  const prAucLoss = calcPrAucLoss(probs, labels);
  const auc = binaryAuc(probs, labels);
  return {
    accuracy,
    precision,
    recall,
    specificity,
    balancedAccuracy,
    brier,
    prAucLoss,
    auc,
  };
}

function binaryAuc(probs: number[], labels: number[]): number {
  if (probs.length !== labels.length || probs.length === 0) return 0.5;
  const pairs = probs
    .map((p, i) => ({ p, y: labels[i]! }))
    .sort((a, b) => b.p - a.p);
  const pos = labels.filter((y) => y === 1).length;
  const neg = labels.length - pos;
  if (pos === 0 || neg === 0) return 0.5;

  let tp = 0;
  let fp = 0;
  let prevTp = 0;
  let prevFp = 0;
  let prevProb = Number.POSITIVE_INFINITY;
  let auc = 0;
  for (const pair of pairs) {
    if (pair.p !== prevProb) {
      auc += trapezoidArea(fp / neg, tp / pos, prevFp / neg, prevTp / pos);
      prevProb = pair.p;
      prevTp = tp;
      prevFp = fp;
    }
    if (pair.y === 1) tp++;
    else fp++;
  }
  auc += trapezoidArea(1, 1, prevFp / neg, prevTp / pos);
  return auc;
}

function trapezoidArea(x1: number, y1: number, x0: number, y0: number): number {
  return (x1 - x0) * (y1 + y0) * 0.5;
}
