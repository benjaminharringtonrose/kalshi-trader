import { memo, type FC } from "react";
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import StatusBadge from "./StatusBadge";
import { theme } from "@/utils/theme";
import type { TradeRecord } from "@/utils/types";
import {
  formatBlotterLeg,
  formatBlotterMoney,
  formatClose,
  formatShortTime,
  predictedMaxWinPnl,
  roundToDecimals,
  tradeBlotterColLayout,
  type TradeBlotterColKey,
} from "./utils";
import { BLOTTER_MOBILE_LAYOUT_MAX_WIDTH } from "./constants";
import { tradeBlotterRowSkeleton } from "./styles";

interface TradeRowProps {
  trade: TradeRecord;
  /** Alternating inset background for readability. */
  zebra?: boolean;
  isLast?: boolean;
}

const TradeRow: FC<TradeRowProps> = ({
  trade,
  zebra = false,
  isLast = false,
}) => {
  const { width: windowW } = useWindowDimensions();
  const mobileCols = windowW < BLOTTER_MOBILE_LAYOUT_MAX_WIDTH;
  const col = (key: TradeBlotterColKey) =>
    tradeBlotterColLayout(key, { mobile: mobileCols });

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
    <View
      style={[
        tradeBlotterRowSkeleton.row,
        styles.tradeRow,
        zebra && styles.tradeRowZebra,
        isLast && styles.tradeRowLast,
      ]}
    >
      <Text style={[styles.cellMuted, col("opened")]}>
        {formatShortTime(trade.createdAt)}
      </Text>
      <Text
        style={[styles.tradeTicker, col("ticker")]}
        numberOfLines={2}
      >
        {trade.ticker.replace(/^KX/, "").replace(/\d.*$/, "")}
      </Text>
      <Text
        style={[styles.cellTitle, col("title")]}
        numberOfLines={2}
      >
        {(trade.title || "—")
          .replace(/\s*\/\s*[Tt]arget [Pp]rice:\s*TBD/g, "")
          .replace(/[Tt]arget [Pp]rice:\s*/g, "Above ")
          .replace(/(\$[\d,]+\.?\d*)$/, "$1?")}
      </Text>
      <Text
        style={[styles.cellMuted, col("close")]}
        numberOfLines={2}
      >
        {formatClose(trade.marketCloseAt)}
      </Text>
      <Text
        style={[styles.cellNum, col("yes")]}
        numberOfLines={1}
      >
        {yesLeg}
      </Text>
      <Text
        style={[styles.cellNum, col("no")]}
        numberOfLines={1}
      >
        {noLeg}
      </Text>
      <Text
        style={[
          styles.cellEdge,
          col("edge"),
          trade.edgePct < 0 ? { color: theme.errorSoft } : {},
        ]}
      >
        {trade.edgePct >= 0 ? "+" : ""}
        {roundToDecimals(trade.edgePct, 1).toFixed(1)}%
      </Text>
      <Text style={[styles.cellNum, col("cost")]}>
        ${formatBlotterMoney(trade.totalCost)}
      </Text>
      <Text style={[styles.cellNum, col("fees")]}>
        ${formatBlotterMoney(trade.totalFees)}
      </Text>
      <Text
        style={[
          styles.cellNum,
          styles.tradePnl,
          col("pnl"),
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
      <View style={[col("status"), styles.statusCol]}>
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
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.borderDivider,
    backgroundColor: theme.cardSubtle,
  },
  tradeRowZebra: {
    backgroundColor: theme.cardInset,
  },
  tradeRowLast: {
    borderBottomWidth: 0,
  },
  tradeTicker: {
    color: theme.textMuted,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  cellTitle: {
    color: theme.textSecondary,
    fontSize: 10,
    fontFamily: "monospace",
    lineHeight: 14,
  },
  cellMuted: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
  },
  cellNum: {
    color: theme.textMuted,
    fontSize: 10,
    textAlign: "right",
    fontFamily: "monospace",
  },
  cellEdge: {
    color: theme.successMuted,
    fontSize: 10,
    textAlign: "right",
    fontFamily: "monospace",
  },
  tradePnl: {
    fontWeight: "700",
  },
});
