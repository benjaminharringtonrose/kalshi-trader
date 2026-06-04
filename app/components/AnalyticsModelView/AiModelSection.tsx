import React, { memo, useCallback, useMemo, useState } from "react";
import { View, Text, ScrollView } from "react-native";
import { useToast } from "@/context/ToastContext";
import ConfirmDialog from "../ConfirmDialog/ConfirmDialog";
import type { ThresholdSweepRow } from "../../utils/aiMetrics";
import {
  brierScore,
  computeConfusion,
  computeConfusionPnl,
  computeInBoundsTrustPnl,
  confidenceThresholdSweepGrid,
  prAucLoss,
  thresholdSweep,
  toAiScoredTrades,
} from "../../utils/aiMetrics";
import type { AiModelStatus, TradeRecord } from "../../utils/types";
import { useSendCommandMutation } from "../../store/commandsApi";
import ActionButton from "../ActionButton/ActionButton";
import CollapsibleSection from "../CollapsibleSection/CollapsibleSection";
import { AiSubSection } from "./AiSubSection";
import {
  AI_PRED_WIN_PROB_BUCKETS,
  DEFAULT_AI_DECISION_THRESHOLD,
  DEFAULT_AI_LOWER_BOUND,
  DEFAULT_AI_UPPER_BOUND,
} from "./constants";
import { fmtDateTime, fmtMoney, fmtPct } from "./formatting";
import { MetricRow, MetricPnlRow } from "./MetricRows";
import { pnlColorStyle } from "./pnlColors";
import { styles } from "./styles";
import { trustSuggestionPnl } from "./utils";

interface AiModelSectionProps {
  trades: TradeRecord[];
  aiModelStatus: AiModelStatus | null;
  aiModelConfidenceThreshold?: number;
  aiModelConfidenceLowerBound?: number;
  aiModelConfidenceUpperBound?: number;
  /** Refetch trades after clearing AI fields (e.g. load full history). */
  onRefreshTrades?: () => void;
}

export const AiModelSection = memo(function AiModelSection({
  trades,
  aiModelStatus,
  aiModelConfidenceThreshold,
  aiModelConfidenceLowerBound,
  aiModelConfidenceUpperBound,
  onRefreshTrades,
}: AiModelSectionProps) {
  const { showToast } = useToast();
  const [clearAiConfirmVisible, setClearAiConfirmVisible] = useState(false);
  const [sendCommand, { isLoading: resettingTradeAi }] =
    useSendCommandMutation();

  const activeThreshold =
    aiModelConfidenceThreshold ?? DEFAULT_AI_DECISION_THRESHOLD;
  const activeLowerBound =
    aiModelConfidenceLowerBound ?? DEFAULT_AI_LOWER_BOUND;
  const activeUpperBound =
    aiModelConfidenceUpperBound ?? DEFAULT_AI_UPPER_BOUND;
  const settledWithPred = useMemo(() => toAiScoredTrades(trades), [trades]);
  const settledWithPredTrades = useMemo(
    () =>
      trades.filter(
        (t) =>
          t.status === "settled" && t.pnl !== null && t.aiPredWinProb != null,
      ),
    [trades],
  );
  const settledWithinDecisionBounds = useMemo(
    () =>
      settledWithPred.filter(
        (t) => t.prob >= activeLowerBound && t.prob <= activeUpperBound,
      ),
    [settledWithPred, activeLowerBound, activeUpperBound],
  );

  const confusion = useMemo(
    () => computeConfusion(settledWithinDecisionBounds, activeThreshold),
    [settledWithinDecisionBounds, activeThreshold],
  );
  const confusionPnl = useMemo(
    () => computeConfusionPnl(settledWithinDecisionBounds, activeThreshold),
    [settledWithinDecisionBounds, activeThreshold],
  );
  const trustPnl = useMemo(
    () =>
      computeInBoundsTrustPnl(
        settledWithinDecisionBounds,
        activeThreshold,
      ),
    [settledWithinDecisionBounds, activeThreshold],
  );
  const brier = useMemo(
    () => brierScore(settledWithinDecisionBounds),
    [settledWithinDecisionBounds],
  );
  const prLoss = useMemo(
    () => prAucLoss(settledWithinDecisionBounds),
    [settledWithinDecisionBounds],
  );
  const thresholdRows: ThresholdSweepRow[] = useMemo(() => {
    return thresholdSweep(
      settledWithinDecisionBounds,
      confidenceThresholdSweepGrid(activeLowerBound),
    );
  }, [settledWithinDecisionBounds, activeLowerBound]);
  const bucketRows = useMemo(() => {
    return AI_PRED_WIN_PROB_BUCKETS.map((b) => {
      const rows = settledWithPredTrades.filter((t) => {
        const p = t.aiPredWinProb ?? 0;
        return p >= b.min && p < b.max;
      });
      const wins = rows.filter((t) => (t.pnl ?? 0) > 0).length;
      const avgPred =
        rows.length > 0
          ? rows.reduce((s, t) => s + (t.aiPredWinProb ?? 0), 0) / rows.length
          : 0;
      return {
        bucket: b.label,
        count: rows.length,
        winRate: rows.length > 0 ? wins / rows.length : 0,
        avgPred,
        trustPnl: trustSuggestionPnl(
          rows,
          activeLowerBound,
          activeUpperBound,
          activeThreshold,
        ),
      };
    }).filter((r) => r.count > 0);
  }, [
    settledWithPredTrades,
    activeLowerBound,
    activeUpperBound,
    activeThreshold,
  ]);

  const runClearTradeAiFields = useCallback(() => {
    void (async () => {
      try {
        const result = await sendCommand({
          command: "reset_trade_ai_fields",
        }).unwrap();
        onRefreshTrades?.();
        const detail =
          typeof result.tradeCount === "number"
            ? `${result.message} (${result.tradeCount} documents)`
            : result.message;
        showToast({ message: detail, type: "success" });
      } catch (err) {
        const text =
          err && typeof err === "object" && "message" in err
            ? String((err as { message: string }).message)
            : String(err);
        showToast({ message: text, type: "error" });
      }
    })();
  }, [onRefreshTrades, sendCommand, showToast]);

  const handleResetTradeAiFields = () => setClearAiConfirmVisible(true);

  const handleConfirmClearAi = () => {
    setClearAiConfirmVisible(false);
    runClearTradeAiFields();
  };

  return (
    <>
    <ConfirmDialog
      visible={clearAiConfirmVisible}
      title="Clear trade AI fields"
      message="Remove AI prediction fields from every trade in Firestore? Use this after changing models so analytics are not mixed with old predictions."
      confirmLabel="Clear"
      destructive
      onConfirm={handleConfirmClearAi}
      onCancel={() => setClearAiConfirmVisible(false)}
    />
    <CollapsibleSection
      title="AI model metrics"
      headerRight={
        <ActionButton
          iconName="delete-sweep"
          accessibilityLabel="Clear AI fields on all trades"
          onPress={handleResetTradeAiFields}
          loading={resettingTradeAi}
          style={styles.analyticsHeaderActionBtn}
        />
      }
    >
      <AiSubSection title="Training (validation)">
        {aiModelStatus?.latest ? (
          <>
            <Text style={styles.aiSubMeta}>
              Last trained {fmtDateTime(aiModelStatus.latest.trainedAt)}
            </Text>
            <View style={styles.aiMetricStack}>
              <MetricRow
                label="Validation accuracy"
                value={fmtPct(aiModelStatus.latest.valAccuracy)}
              />
              <MetricRow
                label="Validation AUC"
                value={aiModelStatus.latest.valAuc.toFixed(3)}
              />
              <MetricRow
                label="Validation loss"
                value={aiModelStatus.latest.valLoss.toFixed(4)}
              />
              {typeof aiModelStatus.latest.valPrAucLoss === "number" ? (
                <MetricRow
                  label="Validation PR-AUC (loss)"
                  value={aiModelStatus.latest.valPrAucLoss.toFixed(3)}
                />
              ) : null}
              {typeof aiModelStatus.latest.valSpecificity === "number" ? (
                <MetricRow
                  label="Validation specificity"
                  value={fmtPct(aiModelStatus.latest.valSpecificity)}
                />
              ) : null}
              {(() => {
                const fpFnWeightedLoss =
                  aiModelStatus.latest.valFpFnWeightedLoss ??
                  aiModelStatus.latest.valFnPnlWeightedLoss ??
                  aiModelStatus.latest.valFnPnlWeightedCost;
                return typeof fpFnWeightedLoss === "number" ? (
                  <MetricPnlRow
                    label="Validation FP/FN weighted loss"
                    amount={-Math.abs(fpFnWeightedLoss)}
                  />
                ) : null;
              })()}
              {typeof (
                aiModelStatus.latest.valTpTnAmount ??
                aiModelStatus.latest.valTpPnlAmount
              ) === "number" ? (
                <MetricPnlRow
                  label="Validation TP/TN amount"
                  amount={
                    aiModelStatus.latest.valTpTnAmount ??
                    aiModelStatus.latest.valTpPnlAmount ??
                    0
                  }
                />
              ) : null}
              {typeof aiModelStatus.latest.valTrustPnl === "number" ? (
                <MetricPnlRow
                  label="Validation trust P&L"
                  amount={aiModelStatus.latest.valTrustPnl}
                />
              ) : null}
              <MetricRow
                label="Train / val samples"
                value={`${aiModelStatus.latest.trainSamples} / ${aiModelStatus.latest.valSamples}`}
              />
            </View>
            {typeof aiModelStatus.latest.recommendedValThreshold ===
            "number" ? (
              <Text style={styles.aiSubMeta}>
                Last run val sweep (in-bounds): best threshold by Trust P&L{" "}
                {fmtPct(aiModelStatus.latest.recommendedValThreshold)}
                {typeof aiModelStatus.latest.recommendedValTrustPnl === "number"
                  ? ` (${fmtMoney(aiModelStatus.latest.recommendedValTrustPnl)} on val)`
                  : ""}
                {typeof aiModelStatus.latest.valInBoundsSweepSamples ===
                "number"
                  ? ` · ${aiModelStatus.latest.valInBoundsSweepSamples} val rows in band`
                  : ""}
                {Math.abs(
                  aiModelStatus.latest.recommendedValThreshold -
                    activeThreshold,
                ) > 0.005
                  ? ` — live gate uses ${fmtPct(activeThreshold)}; consider aligning if you want training and prod to match.`
                  : ""}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={styles.muted}>No completed AI training run yet.</Text>
        )}
      </AiSubSection>

      <AiSubSection title="Live gate">
        <Text style={styles.aiSubHint}>
          Same probability band and decision threshold as the running bot. Later
          blocks use settled trades whose prediction falls inside this band
          (in-bounds).
        </Text>
        <View style={styles.aiMetricStack}>
          <MetricRow
            label="Lower / upper bounds"
            value={`${fmtPct(activeLowerBound)} / ${fmtPct(activeUpperBound)}`}
            compact
          />
          <MetricRow
            label="Decision threshold"
            value={fmtPct(activeThreshold)}
            compact
          />
          <MetricRow
            label="In-bounds samples"
            value={`${confusion.total} / ${settledWithPred.length}`}
            compact
          />
          <MetricPnlRow label="Trust P&L" amount={trustPnl} compact />
        </View>
      </AiSubSection>

      <AiSubSection title="Confusion matrix">
        <Text style={styles.aiSubHint}>
          Rows are predicted win/loss at entry (stored label, else win
          probability vs decision threshold). Columns are actual outcome from
          settled P&L (win if P&L {">"} 0). Only in-bounds trades are included.
        </Text>
        <View style={[styles.confusionTable, styles.aiConfusionTable]}>
          <View style={styles.confusionHeaderRow}>
            <Text style={[styles.confusionCell, styles.confusionCornerCell]}>
              {" "}
            </Text>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Actual win
            </Text>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Actual loss
            </Text>
          </View>
          <View style={styles.confusionRow}>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Pred win
            </Text>
            <Text style={styles.confusionCell}>{confusion.tp}</Text>
            <Text style={styles.confusionCell}>{confusion.fp}</Text>
          </View>
          <View style={styles.confusionRow}>
            <Text style={[styles.confusionCell, styles.confusionHeaderCell]}>
              Pred loss
            </Text>
            <Text style={styles.confusionCell}>{confusion.fn}</Text>
            <Text style={styles.confusionCell}>{confusion.tn}</Text>
          </View>
        </View>
        <View style={[styles.aiMetricStack, styles.aiStackBelowTable]}>
          <MetricRow label="Samples (matrix)" value={confusion.total} compact />
          <MetricRow
            label="Precision / recall"
            value={`${fmtPct(confusion.precision)} / ${fmtPct(confusion.recall)}`}
            compact
          />
          <MetricRow
            label="Specificity"
            value={fmtPct(confusion.specificity)}
            compact
          />
          <MetricRow
            label="Balanced accuracy"
            value={fmtPct(confusion.balancedAccuracy)}
            compact
          />
        </View>
      </AiSubSection>

      <AiSubSection title="Calibration (in-bounds)">
        <View style={styles.aiMetricStack}>
          <MetricRow label="PR-AUC (loss)" value={prLoss.toFixed(3)} compact />
          <MetricRow label="Brier score" value={brier.toFixed(4)} compact />
        </View>
      </AiSubSection>

      <AiSubSection title="Confusion P&amp;L (in-bounds)">
        <View style={styles.aiMetricStack}>
          <MetricPnlRow
            label="TP total / avg"
            amount={confusionPnl.tpPnl}
            compact
          />
          <MetricPnlRow
            label="FP total / avg"
            amount={confusionPnl.fpPnl}
            compact
          />
          <MetricPnlRow
            label="FN total / avg"
            amount={confusionPnl.fnPnl}
            compact
          />
          <MetricPnlRow
            label="TN total / avg"
            amount={confusionPnl.tnPnl}
            compact
          />
          <MetricRow
            label="TP avg / FP avg"
            value={`${fmtMoney(confusionPnl.tpAvgPnl)} / ${fmtMoney(confusionPnl.fpAvgPnl)}`}
            compact
          />
          <MetricRow
            label="FN avg / TN avg"
            value={`${fmtMoney(confusionPnl.fnAvgPnl)} / ${fmtMoney(confusionPnl.tnAvgPnl)}`}
            compact
          />
        </View>
      </AiSubSection>

      <AiSubSection title="Threshold sweep (in-bounds)">
        {thresholdRows.length === 0 ? (
          <Text style={styles.muted}>
            No in-bounds settled trades with AI predictions available.
          </Text>
        ) : (
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.aiHScroll}
          >
            <View style={styles.aiWideTable}>
              <View style={[styles.tableHeader, styles.aiTableHeader]}>
                <Text style={[styles.th, styles.thBucket]}>Thresh</Text>
                <Text style={styles.th}>N</Text>
                <Text style={styles.th}>Take</Text>
                <Text style={styles.th}>Prec</Text>
                <Text style={styles.th}>Rec</Text>
                <Text style={styles.th}>Spec</Text>
                <Text style={styles.th}>Bal</Text>
                <Text style={[styles.th, styles.thTrustPnl]}>
                  Trust P&amp;L
                </Text>
              </View>
              {thresholdRows.map((row) => (
                <View key={row.threshold} style={styles.tableRow}>
                  <Text style={[styles.td, styles.tdBucket]}>
                    {row.threshold.toFixed(2)}
                  </Text>
                  <Text style={styles.td}>{row.samples}</Text>
                  <Text style={styles.td}>{row.accepted}</Text>
                  <Text style={styles.td}>{fmtPct(row.precision)}</Text>
                  <Text style={styles.td}>{fmtPct(row.recall)}</Text>
                  <Text style={styles.td}>{fmtPct(row.specificity)}</Text>
                  <Text style={styles.td}>{fmtPct(row.balancedAccuracy)}</Text>
                  <Text
                    style={[
                      styles.td,
                      styles.tdTrustPnl,
                      styles.tableCellPnl,
                      pnlColorStyle(row.trustPnl),
                    ]}
                  >
                    {fmtMoney(row.trustPnl)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </AiSubSection>

      <AiSubSection title="Win rate by confidence">
        <Text style={styles.aiTrustHint}>
          Trust P&amp;L: realized P&amp;L if you only kept trades the model
          called a win (predicted loss → skipped, $0).
        </Text>
        {bucketRows.length === 0 ? (
          <Text style={styles.muted}>
            No settled trades with recorded AI predictions yet.
          </Text>
        ) : (
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            style={styles.aiHScroll}
          >
            <View style={styles.aiBucketTable}>
              <View style={[styles.tableHeader, styles.aiTableHeader]}>
                <Text style={[styles.th, styles.thBucket]}>Bucket</Text>
                <Text style={styles.th}>N</Text>
                <Text style={styles.th}>Pred %</Text>
                <Text style={styles.th}>Win %</Text>
                <Text style={[styles.th, styles.thTrustPnl]}>
                  Trust P&amp;L
                </Text>
              </View>
              {bucketRows.map((r) => (
                <View key={r.bucket} style={styles.tableRow}>
                  <Text style={[styles.td, styles.tdBucket]}>{r.bucket}</Text>
                  <Text style={styles.td}>{r.count}</Text>
                  <Text style={styles.td}>{fmtPct(r.avgPred)}</Text>
                  <Text style={styles.td}>{fmtPct(r.winRate)}</Text>
                  <Text
                    style={[
                      styles.td,
                      styles.tdTrustPnl,
                      styles.tableCellPnl,
                      pnlColorStyle(r.trustPnl),
                    ]}
                  >
                    {fmtMoney(r.trustPnl)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </AiSubSection>
    </CollapsibleSection>
    </>
  );
});
