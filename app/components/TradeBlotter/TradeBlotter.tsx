import React, { memo, useMemo, useState, type FC } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { useAppSelector } from "../../store/store";
import {
  selectAiModelConfidenceGate,
  selectRecentTrades,
} from "../../store/selectors";
import { DEFAULT_AI_DECISION_THRESHOLD } from "../AnalyticsModelView/constants";
import { useAnalyticsFilteredTrades } from "../../hooks/useAnalyticsFilteredTrades";
import {
  formatCommandError,
  useSendCommandMutation,
} from "../../store/commandsApi";
import { theme } from "../../utils/theme";
import type { TradeRecord } from "../../utils/types";
import ActionButton from "../ActionButton/ActionButton";
import {
  dashboardPanelContainer,
  dashboardSectionTitleText,
} from "../../constants/dashboardChrome";
import { useToast } from "../../context/ToastContext";
import ColumnHeaders from "./ColumnHeaders";
import TradeRow from "./TradeRow";
import {
  isOpenSectionTrade,
  isPendingTrade,
  predictedMaxWinPnl,
  formatBlotterMoney,
} from "./utils";
import { BLOTTER_SECTION_MAX_HEIGHT } from "./constants";

type BlotterSectionProps = {
  label: string;
  trades: TradeRecord[];
  aiConfidenceThreshold: number;
  emptyLabel: string;
  tableScrollContent: { minWidth: number; width: number };
  /** Aggregate max-win P&L for open-style sections only; omit for closed trades. */
  aggregateMaxWinPnl?: number;
  marginTop?: number;
  /** When true and there are no rows, hide the trailing count (Open / Pending). */
  omitCountWhenEmpty?: boolean;
  /** When true, never show the numeric count in the section pill (label only). */
  hidePillCount?: boolean;
};

const BlotterTableSection = memo(function BlotterTableSection({
  label,
  trades,
  aiConfidenceThreshold,
  emptyLabel,
  tableScrollContent,
  aggregateMaxWinPnl,
  marginTop = 0,
  omitCountWhenEmpty = false,
  hidePillCount = false,
}: BlotterSectionProps) {
  const showFooter = trades.length > 0 && aggregateMaxWinPnl !== undefined;
  const showCount =
    !hidePillCount && !(omitCountWhenEmpty && trades.length === 0);

  return (
    <View style={[styles.sectionOuter, marginTop > 0 && { marginTop }]}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionPill}>
          <Text style={styles.sectionPillLabel}>{label}</Text>
          {showCount ? (
            <Text style={styles.sectionPillCount}>{trades.length}</Text>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.tableCard,
          trades.length === 0 && styles.tableCardDormant,
        ]}
      >
        {trades.length > 0 ? (
          <ScrollView
            style={[
              styles.sectionScroll,
              { maxHeight: BLOTTER_SECTION_MAX_HEIGHT },
            ]}
            nestedScrollEnabled
            showsVerticalScrollIndicator
          >
            <ScrollView
              horizontal
              nestedScrollEnabled
              showsHorizontalScrollIndicator
              contentContainerStyle={tableScrollContent}
            >
              <View style={tableScrollContent}>
                <ColumnHeaders />
                {trades.map((t, idx) => (
                  <TradeRow
                    key={t.id}
                    trade={t}
                    aiConfidenceThreshold={aiConfidenceThreshold}
                    zebra={idx % 2 === 1}
                    isLast={idx === trades.length - 1}
                  />
                ))}
              </View>
            </ScrollView>
            {showFooter ? (
              <View style={styles.totalStrip}>
                <Text style={styles.totalStripMeta}>TOTAL</Text>
                <Text style={styles.totalStripValue} numberOfLines={1}>
                  {`${aggregateMaxWinPnl! >= 0 ? "+" : ""}$${formatBlotterMoney(aggregateMaxWinPnl!)}`}
                </Text>
              </View>
            ) : null}
          </ScrollView>
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.empty}>{emptyLabel}</Text>
          </View>
        )}
      </View>
    </View>
  );
});

const TradeBlotter: FC = () => {
  const recentTrades = useAppSelector(selectRecentTrades);
  const { threshold: aiConfidenceThreshold } = useAppSelector(
    selectAiModelConfidenceGate,
  );
  const activeAiThreshold =
    aiConfidenceThreshold ?? DEFAULT_AI_DECISION_THRESHOLD;
  const trades = useAnalyticsFilteredTrades(recentTrades);
  const [sendCommand] = useSendCommandMutation();
  const { showToast } = useToast();
  const [refreshingKalshi, setRefreshingKalshi] = useState(false);

  const handleKalshiRefresh = async () => {
    setRefreshingKalshi(true);
    try {
      const res = await sendCommand({
        command: "refresh_trades_from_kalshi",
      }).unwrap();
      showToast({ message: res.message, type: "success" });
    } catch (err) {
      showToast({
        message: `Kalshi refresh failed: ${formatCommandError(err)}`,
        type: "error",
      });
    } finally {
      setRefreshingKalshi(false);
    }
  };

  const openTrades = useMemo(
    () => trades.filter(isOpenSectionTrade),
    [trades],
  );
  const pendingTrades = useMemo(() => trades.filter(isPendingTrade), [trades]);
  const closedTrades = useMemo(
    () => trades.filter((t) => t.status === "settled" || t.status === "failed"),
    [trades],
  );

  const totalPossibleOpenPnl = useMemo(() => {
    let s = 0;
    for (const t of openTrades) {
      const m = predictedMaxWinPnl(t);
      if (m !== null) s += m;
    }
    return Math.round(s * 100) / 100;
  }, [openTrades]);

  const totalPossiblePendingPnl = useMemo(() => {
    let s = 0;
    for (const t of pendingTrades) {
      const m = predictedMaxWinPnl(t);
      if (m !== null) s += m;
    }
    return Math.round(s * 100) / 100;
  }, [pendingTrades]);

  const { width: windowW } = useWindowDimensions();
  const slimScreen = windowW <= 430;
  const tableWidth = Math.max(748, windowW - 32);

  const tableScrollContent = {
    minWidth: tableWidth,
    width: tableWidth,
  };

  return (
    <View style={styles.container}>
      <View style={styles.hero}>
        <View style={styles.heroTextBlock}>
          <Text style={styles.title}>TRADE BLOTTER</Text>
        </View>
        <View style={[styles.actions, slimScreen && styles.actionsStacked]}>
          <ActionButton
            iconName="refresh"
            accessibilityLabel="Refresh from Kalshi: sync trades and reconcile P&L"
            onPress={handleKalshiRefresh}
            loading={refreshingKalshi}
          />
        </View>
      </View>

      {openTrades.length > 0 ? (
        <BlotterTableSection
          label="Open"
          trades={openTrades}
          aiConfidenceThreshold={activeAiThreshold}
          emptyLabel="No open trades"
          tableScrollContent={tableScrollContent}
          aggregateMaxWinPnl={totalPossibleOpenPnl}
          omitCountWhenEmpty
        />
      ) : null}

      <BlotterTableSection
        label="Closed"
        trades={closedTrades}
        aiConfidenceThreshold={activeAiThreshold}
        emptyLabel="No closed trades"
        tableScrollContent={tableScrollContent}
        marginTop={12}
        hidePillCount
      />

      {pendingTrades.length > 0 ? (
        <BlotterTableSection
          label="Pending"
          trades={pendingTrades}
          aiConfidenceThreshold={activeAiThreshold}
          emptyLabel="No pending trades"
          tableScrollContent={tableScrollContent}
          aggregateMaxWinPnl={totalPossiblePendingPnl}
          marginTop={12}
          omitCountWhenEmpty
        />
      ) : null}
    </View>
  );
};

export default memo(TradeBlotter);

const styles = StyleSheet.create({
  container: {
    ...dashboardPanelContainer,
  },
  hero: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 10,
    // borderBottomWidth: StyleSheet.hairlineWidth,
    // borderBottomColor: theme.border,
  },
  heroTextBlock: {
    flex: 1,
    minWidth: 0,
    paddingRight: 12,
    gap: 4,
  },
  title: {
    ...dashboardSectionTitleText,
  },
  subtitle: {
    color: theme.textSubtle,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 15,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 0,
  },
  actionsStacked: {
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 8,
  },
  sectionOuter: {
    gap: 6,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
  },
  sectionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 999,
    backgroundColor: theme.cardInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.border,
  },
  sectionPillLabel: {
    color: theme.textMuted,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.4,
    fontFamily: "monospace",
    textTransform: "uppercase",
  },
  sectionPillCount: {
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
    color: theme.accent,
    minWidth: 22,
    textAlign: "right",
  },
  tableCard: {
    backgroundColor: theme.card,
    borderRadius: theme.radiusCard,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderDivider,
    overflow: "hidden",
  },
  /** Softer inset when there is no scrollable grid (avoids a tall grey slab). */
  tableCardDormant: {
    backgroundColor: theme.cardInset,
    borderColor: theme.border,
  },
  sectionScroll: {},
  emptyState: {
    paddingVertical: 11,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: {
    color: theme.textSubtle,
    fontSize: 11,
    fontFamily: "monospace",
    textAlign: "center",
    lineHeight: 15,
    fontStyle: "italic",
  },
  totalStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    backgroundColor: theme.cardSubtle,
    gap: 12,
  },
  totalStripMeta: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
    flexShrink: 1,
    letterSpacing: 0.2,
  },
  totalStripValue: {
    color: theme.textSecondary,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: "monospace",
    flexShrink: 0,
  },
});
