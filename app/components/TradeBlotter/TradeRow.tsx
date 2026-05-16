import { TradeRecord } from "@/utils/types";
import { FC, memo } from "react";
import {
  formatBlotterLeg,
  formatBlotterMoney,
  formatClose,
  formatShortTime,
  predictedMaxWinPnl,
  roundToDecimals,
  tradeBlotterColLayout,
} from "./utils";
import { View, Text, StyleSheet } from "react-native";
import StatusBadge from "./StatusBadge";
import { theme } from "@/utils/theme";

interface TradeRowProps {
  trade: TradeRecord;
}

const TradeRow: FC<TradeRowProps> = ({ trade }) => {
  const maxWin = predictedMaxWinPnl(trade);

  const yesLeg =
    trade.yesContracts > 0
      ? formatBlotterLeg(trade.yesContracts, trade.yesPrice)
      : "—";

  const noLeg =
    trade.noContracts > 0
      ? formatBlotterLeg(trade.noContracts, trade.noPrice)
      : "—";

  return (
    <View style={styles.tradeRow}>
      <Text style={[styles.cellMuted, tradeBlotterColLayout("opened")]}>
        {formatShortTime(trade.createdAt)}
      </Text>
      <Text
        style={[styles.tradeTicker, tradeBlotterColLayout("ticker")]}
        numberOfLines={2}
      >
        {trade.ticker.replace(/^KX/, "").replace(/\d.*$/, "")}
      </Text>
      <Text
        style={[styles.cellTitle, tradeBlotterColLayout("title")]}
        numberOfLines={2}
      >
        {(trade.title || "—")
          .replace(/\s*\/\s*[Tt]arget [Pp]rice:\s*TBD/g, "")
          .replace(/[Tt]arget [Pp]rice:\s*/g, "Above ")
          .replace(/(\$[\d,]+\.?\d*)$/, "$1?")}
      </Text>
      <Text
        style={[styles.cellMuted, tradeBlotterColLayout("close")]}
        numberOfLines={2}
      >
        {formatClose(trade.marketCloseAt)}
      </Text>
      <Text
        style={[styles.cellNum, tradeBlotterColLayout("yes")]}
        numberOfLines={1}
      >
        {yesLeg}
      </Text>
      <Text
        style={[styles.cellNum, tradeBlotterColLayout("no")]}
        numberOfLines={1}
      >
        {noLeg}
      </Text>
      <Text
        style={[
          styles.cellEdge,
          tradeBlotterColLayout("edge"),
          trade.edgePct < 0 ? { color: theme.errorSoft } : {},
        ]}
      >
        {trade.edgePct >= 0 ? "+" : ""}
        {roundToDecimals(trade.edgePct, 1).toFixed(1)}%
      </Text>
      <Text style={[styles.cellNum, tradeBlotterColLayout("cost")]}>
        ${formatBlotterMoney(trade.totalCost)}
      </Text>
      <Text style={[styles.cellNum, tradeBlotterColLayout("fees")]}>
        ${formatBlotterMoney(trade.totalFees)}
      </Text>
      <Text
        style={[
          styles.cellNum,
          styles.tradePnl,
          tradeBlotterColLayout("pnl"),
          trade.pnl !== null
            ? { color: trade.pnl >= 0 ? theme.success : theme.error }
            : maxWin !== null
              ? { color: theme.textMuted }
              : {},
        ]}
      >
        {trade.pnl !== null
          ? `$${formatBlotterMoney(trade.pnl)}`
          : maxWin !== null
            ? `${maxWin >= 0 ? "+" : ""}$${formatBlotterMoney(maxWin)}`
            : "—"}
      </Text>
      <View style={[tradeBlotterColLayout("status"), styles.statusCol]}>
        <StatusBadge status={trade.status} />
      </View>
    </View>
  );
};

export default memo(TradeRow);

const styles = StyleSheet.create({
  statusCol: {
    alignItems: "flex-end",
    justifyContent: "center",
  },
  tradeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    gap: 6,
    width: "100%",
  },
  tradeTicker: {
    color: theme.textSecondary,
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellTitle: {
    color: theme.textMuted,
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellMuted: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
  },
  cellNum: {
    color: theme.textMuted,
    fontSize: 9,
    textAlign: "right",
    fontFamily: "monospace",
  },
  cellEdge: {
    color: theme.successMuted,
    fontSize: 9,
    textAlign: "right",
    fontFamily: "monospace",
  },
  tradePnl: {
    fontWeight: "600",
  },
});
