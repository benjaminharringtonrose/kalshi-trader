import React, { useMemo } from "react";
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import {
  buildCliPrintModel,
  type TradeRecord as CliTradeRecord,
} from "@kalshi/cli-trade-analysis";
import { firebaseConfig } from "../lib/firebase";
import { useFullHistoryTrades } from "../hooks/useFullHistoryTrades";
import AnalyticsModelView from "./analytics/AnalyticsModelView";

export default function TradeAnalysisScreen() {
  const {
    datasetTrades,
    isPartialDataset,
    fullHistoryStale,
    loadFullHistory,
    loading: fullHistoryLoading,
    error: fullHistoryError,
  } = useFullHistoryTrades();

  const model = useMemo(
    () =>
      buildCliPrintModel(datasetTrades as CliTradeRecord[], {
        projectId: firebaseConfig.projectId,
        outputPath: "(app)",
      }),
    [datasetTrades],
  );

  const tabBarHeight = useBottomTabBarHeight();

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: tabBarHeight + 28 },
      ]}
      nestedScrollEnabled
    >
      <Text style={styles.header}>ANALYTICS</Text>

      <View style={styles.scopeCard}>
        <Text style={styles.scopeTitle}>TRADE DATASET</Text>
        <Text style={styles.scopeSub}>
          {isPartialDataset
            ? "Using last 200 trades (live listener). Load full history for complete stats."
            : fullHistoryStale
              ? "Full history loaded — may be outdated until you refresh."
              : "Full history loaded."}
        </Text>
        <View style={styles.scopeActions}>
          <Pressable
            style={[
              styles.loadBtn,
              fullHistoryLoading && styles.loadBtnDisabled,
            ]}
            onPress={loadFullHistory}
            disabled={fullHistoryLoading}
          >
            {fullHistoryLoading ? (
              <ActivityIndicator color="#d1d5db" size="small" />
            ) : (
              <Text style={styles.loadBtnText}>
                {isPartialDataset ? "Load full history" : "Refresh full history"}
              </Text>
            )}
          </Pressable>
        </View>
        {fullHistoryError ? (
          <Text style={styles.errorText}>{fullHistoryError}</Text>
        ) : null}
      </View>

      <View style={styles.gap} />

      <AnalyticsModelView model={model} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
  },
  header: {
    color: "#e5e7eb",
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 12,
    letterSpacing: 2,
  },
  gap: {
    height: 12,
  },
  scopeCard: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
  },
  scopeTitle: {
    color: "#9ca3af",
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 6,
  },
  scopeSub: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 8,
  },
  scopeActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  loadBtn: {
    alignSelf: "flex-start",
    backgroundColor: "#1e3a8a",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  loadBtnDisabled: {
    opacity: 0.6,
  },
  loadBtnText: {
    color: "#d1d5db",
    fontSize: 11,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  errorText: {
    color: "#f87171",
    fontSize: 10,
    fontFamily: "monospace",
    marginTop: 8,
  },
});
