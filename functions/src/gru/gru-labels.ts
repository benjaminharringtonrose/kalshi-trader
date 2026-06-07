import type { TradeRecord } from "../types";
import { NEAR_STRIKE_PCT_THRESHOLD } from "./gru-features";

function directionalEntrySpotMomentumPct(
  raw: number | undefined,
  isYesSide: boolean,
): number {
  if (!Number.isFinite(raw)) return 0;
  return isYesSide ? (raw as number) : -(raw as number);
}

export type GruLabelMode = "settlement_pnl" | "block_entry";

export interface BlockEntryLabelOptions {
  nearStrikePct: number;
  /** YES entries with RSI at or above this count as structural block-risk. */
  rsiExhaustionMin: number;
  /** Side-aligned spot momentum below this counts as adverse. */
  momentumAdverseMax: number;
  /** Chosen-leg Kalshi trend at or above this with adverse spot mom → divergence. */
  trendDivergenceMin: number;
}

const DEFAULT_BLOCK_LABEL_OPTS: BlockEntryLabelOptions = {
  nearStrikePct: NEAR_STRIKE_PCT_THRESHOLD,
  rsiExhaustionMin: 70,
  momentumAdverseMax: 0,
  trendDivergenceMin: 0.9,
};

function sideFlags(yesContracts: number, noContracts: number): {
  isYes: boolean;
  isNo: boolean;
} {
  if (yesContracts > 0 && noContracts <= 0) return { isYes: true, isNo: false };
  if (noContracts > 0 && yesContracts <= 0) return { isYes: false, isNo: true };
  return { isYes: false, isNo: false };
}

/** Near-strike coin-flip zone (|raw spot−strike %| ≤ threshold). */
export function isNearStrikeEntry(
  entrySpotVsStrikePct: number | undefined,
  nearStrikePct: number,
): boolean {
  if (!Number.isFinite(entrySpotVsStrikePct)) return false;
  return Math.abs(entrySpotVsStrikePct!) <= nearStrikePct;
}

/**
 * Heuristic "should have blocked at entry" from FP analysis: near strike plus
 * spot exhaustion, adverse momentum, or Kalshi-trend vs spot divergence.
 */
export function structuralEntryBlockRisk(
  trade: TradeRecord,
  opts: BlockEntryLabelOptions = DEFAULT_BLOCK_LABEL_OPTS,
): boolean {
  if (!isNearStrikeEntry(trade.entrySpotVsStrikePct, opts.nearStrikePct)) {
    return false;
  }

  const side = sideFlags(trade.yesContracts, trade.noContracts);
  const dirMom = directionalEntrySpotMomentumPct(
    trade.entrySpotMomentumPct,
    side.isYes,
  );

  if (side.isYes && Number.isFinite(trade.entryRsi)) {
    if ((trade.entryRsi as number) >= opts.rsiExhaustionMin) return true;
  }

  if (dirMom < opts.momentumAdverseMax) return true;

  const chosenTrend = side.isYes
    ? (trade.entryTrendUpStrength ?? trade.sizingStrength ?? 0)
    : (trade.entryTrendDownStrength ?? trade.sizingStrength ?? 0);
  if (chosenTrend >= opts.trendDivergenceMin && dirMom < 0) {
    return true;
  }

  return false;
}

/**
 * Gate-focused label: y=1 → treat as win (do not block), y=0 → treat as loss (block).
 * Losses always y=0; profitable trades with structural FP pattern are y=0 as hard negatives.
 */
export function blockEntryWinLabel(
  trade: TradeRecord,
  pnl: number,
  opts?: BlockEntryLabelOptions,
): number {
  if (pnl <= 0) return 0;
  if (structuralEntryBlockRisk(trade, opts)) return 0;
  return 1;
}

export function settlementPnlWinLabel(pnl: number): number {
  return pnl > 0 ? 1 : 0;
}

export function sequenceWinLabel(args: {
  trade: TradeRecord;
  pnl: number;
  labelMode: GruLabelMode;
  blockEntryOpts?: BlockEntryLabelOptions;
}): number {
  if (args.labelMode === "block_entry") {
    return blockEntryWinLabel(args.trade, args.pnl, args.blockEntryOpts);
  }
  return settlementPnlWinLabel(args.pnl);
}

export function parseGruLabelMode(raw: string | undefined): GruLabelMode {
  const s = (raw ?? "settlement_pnl").trim().toLowerCase();
  if (s === "block_entry" || s === "block-entry" || s === "block") {
    return "block_entry";
  }
  return "settlement_pnl";
}

export function blockEntryLabelOptionsFromEnv(): BlockEntryLabelOptions {
  const num = (key: string, fallback: number) => {
    const v = process.env[key];
    if (v === undefined || v === "") return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    nearStrikePct: num(
      "AI_MODEL_BLOCK_LABEL_NEAR_STRIKE_PCT",
      DEFAULT_BLOCK_LABEL_OPTS.nearStrikePct,
    ),
    rsiExhaustionMin: num(
      "AI_MODEL_BLOCK_LABEL_RSI_EXHAUSTION",
      DEFAULT_BLOCK_LABEL_OPTS.rsiExhaustionMin,
    ),
    momentumAdverseMax: num(
      "AI_MODEL_BLOCK_LABEL_MOMENTUM_MAX",
      DEFAULT_BLOCK_LABEL_OPTS.momentumAdverseMax,
    ),
    trendDivergenceMin: num(
      "AI_MODEL_BLOCK_LABEL_TREND_DIVERGENCE_MIN",
      DEFAULT_BLOCK_LABEL_OPTS.trendDivergenceMin,
    ),
  };
}
