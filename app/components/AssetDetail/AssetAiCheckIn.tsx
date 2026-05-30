import React, {
  FC,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { View, Text, StyleSheet } from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import ActionButton from "../ActionButton/ActionButton";
import { theme } from "../../utils/theme";
import {
  dashboardPanelContainer,
  dashboardPanelHeaderRow,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import {
  useAiStrikePreviewMutation,
  formatCommandError,
} from "../../store/commandsApi";
import type { AiStrikePreviewResult } from "../../utils/types";
import {
  buildPreviewSignal,
  type PreviewSide,
} from "./assetMarketLiveUtils";
import type { useAssetMarketLive } from "./useAssetMarketLive";

type LiveCtx = ReturnType<typeof useAssetMarketLive>;

type EphemeralCheckIn = {
  marketTicker: string;
  closeTs: number;
  side: PreviewSide;
  result: AiStrikePreviewResult;
  checkedAt: string;
};

interface AssetAiCheckInProps {
  symbol: string;
  rsi: number | null;
  momentum5mPct: number | null;
  live: LiveCtx;
}

function fmtPct(p: number): string {
  return `${(100 * p).toFixed(1)}%`;
}

const AssetAiCheckIn: FC<AssetAiCheckInProps> = ({
  symbol,
  rsi,
  momentum5mPct,
  live,
}) => {
  const {
    primaryMarket,
    activeSignal,
    settled,
    defaultSide,
    minContracts,
    closeTs,
  } = live;

  const [previewSide, setPreviewSide] = useState<PreviewSide>(defaultSide);
  const [checkIn, setCheckIn] = useState<EphemeralCheckIn | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [runPreview, { isLoading }] = useAiStrikePreviewMutation();

  useEffect(() => {
    setPreviewSide(defaultSide);
  }, [defaultSide, primaryMarket?.ticker, activeSignal?.ticker]);

  const marketKey = primaryMarket?.ticker ?? activeSignal?.ticker ?? null;

  useEffect(() => {
    if (!checkIn) return;
    const expired =
      settled ||
      (closeTs != null && Date.now() >= closeTs * 1000) ||
      marketKey !== checkIn.marketTicker;
    if (expired) setCheckIn(null);
  }, [checkIn, settled, closeTs, marketKey]);

  const runCheckIn = useCallback(async () => {
    const market = primaryMarket;
    if (!market) return;

    const useLiveSignal =
      activeSignal != null &&
      activeSignal.ticker === market.ticker &&
      (activeSignal.side === "yes" || activeSignal.side === "no");

    const signal = useLiveSignal
      ? activeSignal
      : buildPreviewSignal({
          market,
          side: previewSide,
          suggestedPositionSize: minContracts,
          strategy: activeSignal?.strategy,
          entryRsi: rsi,
          entrySpotMomentumPct: momentum5mPct,
        });

    const sideUsed: PreviewSide = useLiveSignal
      ? (activeSignal.side as PreviewSide)
      : previewSide;

    try {
      const result = await runPreview({ signal }).unwrap();
      setPreviewError(null);
      setCheckIn({
        marketTicker: market.ticker,
        closeTs: market.closeTs,
        side: sideUsed,
        result,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      setCheckIn(null);
      setPreviewError(formatCommandError(err));
    }
  }, [
    primaryMarket,
    activeSignal,
    previewSide,
    minContracts,
    rsi,
    momentum5mPct,
    runPreview,
  ]);

  const displayResult = useMemo(() => {
    if (!checkIn || settled) return null;
    if (marketKey !== checkIn.marketTicker) return null;
    return checkIn.result;
  }, [checkIn, settled, marketKey]);

  const canRun = primaryMarket != null && !settled && !isLoading;

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>AI check-in</Text>
      </View>
      <Text style={styles.subtitle}>
        One-off preview against current spot and scan data. Not saved to trades
        or Analytics metrics — clears when this market settles.
      </Text>

      {!primaryMarket ? (
        <Text style={styles.hint}>
          Need an active scanned market for {symbol} to run a check-in.
        </Text>
      ) : settled ? (
        <Text style={styles.hint}>
          This market has settled. Check-in will be available on the next
          interval.
        </Text>
      ) : (
        <>
          {!activeSignal ||
          activeSignal.side === "both" ||
          !activeSignal.side ? (
            <View style={styles.sideRow}>
              <Text style={styles.sideLabel}>Side</Text>
              <View style={styles.sidePills}>
                {(["yes", "no"] as const).map((s) => (
                  <HapticPressable
                    key={s}
                    onPress={() => setPreviewSide(s)}
                    style={[
                      styles.sidePill,
                      previewSide === s && styles.sidePillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.sidePillText,
                        previewSide === s && styles.sidePillTextActive,
                      ]}
                    >
                      {s.toUpperCase()}
                    </Text>
                  </HapticPressable>
                ))}
              </View>
            </View>
          ) : (
            <Text style={styles.hint}>
              Using live signal side:{" "}
              <Text style={styles.hintAccent}>
                {activeSignal.side.toUpperCase()}
              </Text>
            </Text>
          )}

          <ActionButton
            label="Run AI check-in"
            onPress={() => void runCheckIn()}
            loading={isLoading}
            disabled={!canRun}
            style={styles.runBtn}
          />

          {previewError ? (
            <Text style={styles.error}>{previewError}</Text>
          ) : null}

          {displayResult?.ok === false ? (
            <Text style={styles.error}>{displayResult.error}</Text>
          ) : null}

          {displayResult?.ok ? (
            <View style={styles.resultCard}>
              <View style={styles.resultHead}>
                <Text
                  style={[
                    styles.verdict,
                    displayResult.prediction.aiPredLabel === "win"
                      ? styles.verdictWin
                      : styles.verdictLoss,
                  ]}
                >
                  {displayResult.prediction.aiPredLabel === "win"
                    ? "WIN"
                    : "LOSS"}
                </Text>
                <Text style={styles.prob}>
                  {fmtPct(displayResult.prediction.aiPredWinProb)} win prob
                </Text>
              </View>
              <Text style={styles.resultMeta}>
                Confidence {fmtPct(displayResult.prediction.aiPredConfidence)}{" "}
                · model {displayResult.prediction.aiModelVersion}
              </Text>
              <Text style={styles.resultMeta}>
                Spot ${displayResult.spotPrice.toLocaleString()} · strike $
                {displayResult.strikePrice.toLocaleString()} ·{" "}
                {displayResult.entrySpotVsStrikePct >= 0 ? "+" : ""}
                {displayResult.entrySpotVsStrikePct.toFixed(2)}% from strike
              </Text>
              <Text style={styles.resultMeta}>
                {displayResult.prediction.aiPredWinProb >=
                  displayResult.confidenceLowerBound &&
                displayResult.prediction.aiPredWinProb <=
                  displayResult.confidenceUpperBound
                  ? `In gate band (${displayResult.confidenceLowerBound}–${displayResult.confidenceUpperBound}); live threshold ${displayResult.confidenceThreshold}`
                  : `Out of gate band (${displayResult.confidenceLowerBound}–${displayResult.confidenceUpperBound}) — bot would not apply the AI gate`}
              </Text>
              <Text style={styles.resultFoot}>
                Sequence {displayResult.sequenceTradesUsed}/
                {displayResult.sequenceLengthRequired - 1} prior trades
              </Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    ...dashboardPanelContainer,
  },
  header: {
    ...dashboardPanelHeaderRow,
    marginBottom: 4,
    paddingBottom: 0,
  },
  title: {
    ...dashboardSectionTitleText,
  },
  subtitle: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
    lineHeight: 14,
    marginBottom: 12,
  },
  hint: {
    color: theme.textMuted,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 15,
  },
  hintAccent: {
    color: theme.accent,
    fontWeight: "700",
  },
  sideRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  sideLabel: {
    color: theme.textFaint,
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  sidePills: {
    flexDirection: "row",
    gap: 6,
  },
  sidePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    backgroundColor: theme.accentMutedBgAlt,
  },
  sidePillActive: {
    borderColor: theme.accentBorderStrong,
  },
  sidePillText: {
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textSubtle,
  },
  sidePillTextActive: {
    color: theme.accent,
  },
  runBtn: {
    alignSelf: "flex-start",
    marginBottom: 10,
  },
  error: {
    color: theme.error,
    fontSize: 11,
    fontFamily: "monospace",
    marginTop: 4,
  },
  resultCard: {
    marginTop: 4,
    padding: 12,
    borderRadius: theme.radiusCard,
    backgroundColor: theme.cardInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderDivider,
    gap: 6,
  },
  resultHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  verdict: {
    fontSize: 18,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 1,
  },
  verdictWin: {
    color: theme.success,
  },
  verdictLoss: {
    color: theme.error,
  },
  prob: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace",
    color: theme.textPrimary,
  },
  resultMeta: {
    fontSize: 10,
    fontFamily: "monospace",
    color: theme.textMuted,
    lineHeight: 14,
  },
  resultFoot: {
    fontSize: 9,
    fontFamily: "monospace",
    color: theme.textFaint,
    marginTop: 2,
  },
});

export default memo(AssetAiCheckIn);
