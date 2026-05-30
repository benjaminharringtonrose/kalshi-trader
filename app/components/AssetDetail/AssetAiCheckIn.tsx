import React, {
  FC,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { View, Text, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import HapticPressable from "../HapticPressable/HapticPressable";
import ScalePressable from "../ScalePressable/ScalePressable";
import { theme } from "../../utils/theme";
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
import AssetDetailSection from "./AssetDetailSection";
import { assetDetailStyles } from "./assetDetailStyles";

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
  const isWin =
    displayResult?.ok && displayResult.prediction.aiPredLabel === "win";

  return (
    <AssetDetailSection
      title="AI check-in"
      icon="sparkles"
      variant="default"
      subtitle="Ephemeral preview only — not saved to Analytics. Clears when this market settles."
    >
      {!primaryMarket ? (
        <View style={styles.emptyBlock}>
          <Ionicons name="hourglass-outline" size={22} color={theme.textFaint} />
          <Text style={assetDetailStyles.emptyText}>
            Need an active scanned market for {symbol} to run a check-in.
          </Text>
        </View>
      ) : settled ? (
        <View style={styles.emptyBlock}>
          <Ionicons name="checkmark-done" size={22} color={theme.textFaint} />
          <Text style={assetDetailStyles.emptyText}>
            This market has settled. Check-in unlocks on the next interval.
          </Text>
        </View>
      ) : (
        <>
          {!activeSignal ||
          activeSignal.side === "both" ||
          !activeSignal.side ? (
            <View style={styles.sideRow}>
              <Text style={styles.sideLabel}>Preview side</Text>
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
            <View style={styles.signalHint}>
              <Ionicons name="flash" size={14} color={theme.accent} />
              <Text style={styles.signalHintText}>
                Using live signal ·{" "}
                <Text style={styles.signalHintAccent}>
                  {activeSignal.side.toUpperCase()}
                </Text>
              </Text>
            </View>
          )}

          <ScalePressable
            onPress={() => void runCheckIn()}
            disabled={!canRun}
            style={[styles.ctaOuter, !canRun && styles.ctaDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Run AI check-in"
          >
            <LinearGradient
              colors={
                canRun
                  ? ["rgba(129, 140, 248, 0.45)", "rgba(99, 102, 241, 0.28)"]
                  : ["rgba(60, 60, 70, 0.3)", "rgba(40, 40, 50, 0.2)"]
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.ctaGradient}
            >
              {isLoading ? (
                <Text style={styles.ctaText}>Running model…</Text>
              ) : (
                <>
                  <Ionicons name="sparkles" size={16} color={theme.accent} />
                  <Text style={styles.ctaText}>Run AI check-in</Text>
                </>
              )}
            </LinearGradient>
          </ScalePressable>

          {previewError ? (
            <Text style={styles.error}>{previewError}</Text>
          ) : null}

          {displayResult?.ok === false ? (
            <Text style={styles.error}>{displayResult.error}</Text>
          ) : null}

          {displayResult?.ok ? (
            <View
              style={[
                styles.resultCard,
                isWin ? styles.resultCardWin : styles.resultCardLoss,
              ]}
            >
              <View style={styles.resultHead}>
                <View
                  style={[
                    styles.verdictPill,
                    isWin ? styles.verdictPillWin : styles.verdictPillLoss,
                  ]}
                >
                  <Text
                    style={[
                      styles.verdict,
                      isWin ? styles.verdictWin : styles.verdictLoss,
                    ]}
                  >
                    {isWin ? "WIN" : "LOSS"}
                  </Text>
                </View>
                <Text style={styles.prob}>
                  {fmtPct(displayResult.prediction.aiPredWinProb)}
                </Text>
              </View>
              <Text style={styles.probCaption}>win probability</Text>
              <View style={styles.resultDivider} />
              <Text style={styles.resultMeta}>
                Confidence {fmtPct(displayResult.prediction.aiPredConfidence)}{" "}
                · {displayResult.prediction.aiModelVersion}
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
                  ? `In gate band (${displayResult.confidenceLowerBound}–${displayResult.confidenceUpperBound}) · threshold ${displayResult.confidenceThreshold}`
                  : `Out of gate band — bot would not apply the AI gate`}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </AssetDetailSection>
  );
};

const styles = StyleSheet.create({
  emptyBlock: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  sideRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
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
    gap: 8,
    flex: 1,
  },
  sidePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    backgroundColor: theme.cardInset,
    alignItems: "center",
  },
  sidePillActive: {
    borderColor: theme.accentBorderStrong,
    backgroundColor: theme.accentMutedBg,
  },
  sidePillText: {
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textSubtle,
  },
  sidePillTextActive: {
    color: theme.accent,
  },
  signalHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
    padding: 10,
    borderRadius: 8,
    backgroundColor: theme.accentMutedBgAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.accentBorderStrong,
  },
  signalHintText: {
    flex: 1,
    fontSize: 11,
    fontFamily: "monospace",
    color: theme.textMuted,
  },
  signalHintAccent: {
    color: theme.accent,
    fontWeight: "700",
  },
  ctaOuter: {
    borderRadius: 10,
    overflow: "hidden",
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.accentBorderStrong,
  },
  ctaDisabled: {
    opacity: 0.55,
    borderColor: theme.border,
  },
  ctaGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  ctaText: {
    color: theme.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.5,
  },
  error: {
    color: theme.error,
    fontSize: 11,
    fontFamily: "monospace",
    marginBottom: 8,
  },
  resultCard: {
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  resultCardWin: {
    backgroundColor: theme.successMutedBg,
    borderColor: theme.successBorderMuted,
  },
  resultCardLoss: {
    backgroundColor: theme.errorMutedBg,
    borderColor: theme.errorBorderSoft,
  },
  resultHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  verdictPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  verdictPillWin: {
    backgroundColor: "rgba(79, 168, 114, 0.2)",
  },
  verdictPillLoss: {
    backgroundColor: "rgba(220, 107, 107, 0.2)",
  },
  verdict: {
    fontSize: 14,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 1.5,
  },
  verdictWin: {
    color: theme.success,
  },
  verdictLoss: {
    color: theme.error,
  },
  prob: {
    fontSize: 22,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.textPrimary,
  },
  probCaption: {
    fontSize: 9,
    fontFamily: "monospace",
    color: theme.textFaint,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginTop: -4,
  },
  resultDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.borderDivider,
    marginVertical: 6,
  },
  resultMeta: {
    fontSize: 10,
    fontFamily: "monospace",
    color: theme.textMuted,
    lineHeight: 15,
  },
});

export default memo(AssetAiCheckIn);
