import { createApi, fakeBaseQuery } from "@reduxjs/toolkit/query/react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../utils/firebase";
import type { AiStrikePreviewResult, Signal } from "../utils/types";

interface CommandPayload {
  command:
    | "pause"
    | "resume"
    | "reset_paper"
    | "fund_paper"
    | "toggle_strategy"
    | "toggle_paper"
    | "update_config"
    | "reconcile_pnl"
    | "sync_kalshi_app_trades"
    | "refresh_trades_from_kalshi"
    | "dry_run_cycle"
    | "reset_trade_ai_fields";
  strategyId?: string;
  /** Positive USD amount for `fund_paper`. */
  amount?: number;
  marketScope?:
    | "global"
    | "KXBTC"
    | "KXETH"
    | "KXSOL"
    | "KXXRP"
    | "KXDOGE"
    | "KXBNB"
    | "KXHYPE";
  overrides?: {
    maxPositionSize?: number;
    maxOpenPositions?: number;
    dailyLossLimit?: number;
    totalCapitalLimit?: number;
    lossStreakPauseEnabled?: boolean;
    lossStreakMinLosses?: number;
    lossStreakWindowMinutes?: number;
    lossStreakMaxLossAmount?: number;
    lossStreakAutoResumeAfterHours?: number;
    shortTermMaxCloseHours?: number;
    shortTermMinCloseMinutes?: number;
    minMinutesAfterOpen?: number;
    minMinutesBeforeClose?: number;
    maxMinutesToClose?: number;
    disabledEntryHoursEt?: number[];
    entryHoursStrictModeEnabled?: boolean;
    entryHoursStrictMinStrikeDistancePct?: number;
    minStrikeDistancePct?: number;
    positionSizingMode?: "edge" | "trend_spread";
    positionSizingTrendWeight?: number;
    positionSizingSpreadRef?: number;
    maxSpread?: number;
    maxDirectionalSpread?: number;
    minDisplacement?: number;
    minTrendStrength?: number;
    volumeMinTrendForEntry?: number;
    rsiExhaustionGateEnabled?: boolean;
    rsiExhaustionMaxEntry15mYes?: number;
    topUpEnabled?: boolean;
    topUpMinSpotVsStrikePct?: number;
    topUpCooldownSec?: number;
    topUpMinCyclesSinceOpen?: number;
    topUpMinMinutesSinceFirstOpen?: number;
    topUpMaxCount?: number;
    topUpEdgeMultiplier?: number;
    topUpTrendMultiplier?: number;
    topUpMaxMinutesToClose?: number;
    earlyTakeProfitEnabled?: boolean;
    earlyTakeProfitPrice?: number;
    earlyTakeProfitMinMinutesLeft?: number;
    earlyTakeProfitMaxSpotDistancePct?: number;
    earlyCutLossEnabled?: boolean;
    earlyCutLossPrice?: number;
    earlyCutLossMinMinutesLeft?: number;
    /** @deprecated Use `aiModelBlockPredictedLosses`. */
    aiModelBlockInBandLosses?: boolean;
    /** @deprecated Use `aiModelBlockPredictedLosses`. */
    aiModelEnabled?: boolean;
    aiModelBlockPredictedLosses?: boolean;
    aiModelConfidenceThreshold?: number;
    aiDecisionMultiplier?: number;
    aiLossDecisionMultiplier?: number;
    exitMonitorEnabled?: boolean;
    stopLossPct?: number;
    stopLossSpotProximityPct?: number;
    cryptoEventPrefixes?: string[];
    highEdgeDeferEnabled?: boolean;
    dualLegEdgeSelectionEnabled?: boolean;
    highEdgeDeferMinEdgePct?: number;
    highEdgeDeferMaxMarketAgeMinutes?: number;
    highEdgeDeferMinSpread?: number;
    highEdgeDeferThinHistoryExtraSnapshots?: number;
    spotMovePushEnabled?: boolean;
    /** @deprecated Use `spotMovePushMinMovePctByPrefix`. */
    spotMovePushMinMovePct?: number;
    spotMovePushMinMovePctByPrefix?: Record<string, number>;
    spotMovePushWatchPrefixes?: string[];
  };
}

interface CommandResponse {
  success: boolean;
  message: string;
  tradeCount?: number;
  batchCommits?: number;
}

/** Match Cloud Function `commandHandler` timeout (240s); default callable client is 70s. */
const COMMAND_HANDLER_TIMEOUT_MS = 240_000;

const LONG_RUNNING_COMMANDS = new Set<CommandPayload["command"]>([
  "refresh_trades_from_kalshi",
  "sync_kalshi_app_trades",
  "reconcile_pnl",
]);

const AI_PREVIEW_TIMEOUT_MS = 120_000;

type AiStrikePreviewPayload = {
  command: "ai_preview_strike";
  signal: Signal;
  strikePrice?: number;
};

export const commandsApi = createApi({
  reducerPath: "commandsApi",
  baseQuery: fakeBaseQuery(),
  endpoints: (builder) => ({
    sendCommand: builder.mutation<CommandResponse, CommandPayload>({
      queryFn: async (cmd) => {
        try {
          const fn = httpsCallable<CommandPayload, CommandResponse>(
            functions,
            "commandHandler",
            LONG_RUNNING_COMMANDS.has(cmd.command)
              ? { timeout: COMMAND_HANDLER_TIMEOUT_MS }
              : undefined,
          );
          const result = await fn(cmd);
          return { data: result.data };
        } catch (error) {
          return {
            error: {
              status: "CUSTOM_ERROR",
              error: error instanceof Error ? error.message : String(error),
            },
          };
        }
      },
    }),
    aiStrikePreview: builder.mutation<
      AiStrikePreviewResult,
      { signal: Signal; strikePrice?: number }
    >({
      queryFn: async ({ signal, strikePrice }) => {
        try {
          const fn = httpsCallable<
            AiStrikePreviewPayload,
            AiStrikePreviewResult
          >(functions, "commandHandler", { timeout: AI_PREVIEW_TIMEOUT_MS });
          const result = await fn({
            command: "ai_preview_strike",
            signal,
            ...(strikePrice !== undefined ? { strikePrice } : {}),
          });
          return { data: result.data };
        } catch (error) {
          return {
            error: {
              status: "CUSTOM_ERROR",
              error: error instanceof Error ? error.message : String(error),
            },
          };
        }
      },
    }),
  }),
});

export const { useSendCommandMutation, useAiStrikePreviewMutation } =
  commandsApi;

/** RTK / Firebase callable errors → short user-facing text. */
export function formatCommandError(err: unknown): string {
  if (err && typeof err === "object") {
    if (
      "message" in err &&
      typeof (err as { message: unknown }).message === "string"
    ) {
      return (err as { message: string }).message;
    }
    if (
      "error" in err &&
      typeof (err as { error: unknown }).error === "string"
    ) {
      return (err as { error: string }).error;
    }
    if ("data" in err && typeof (err as { data: unknown }).data === "string") {
      return (err as { data: string }).data;
    }
  }
  return err instanceof Error ? err.message : String(err);
}
