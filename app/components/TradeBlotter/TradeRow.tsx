import { memo, type FC } from "react";
import {
  View,
  Text,
  StyleSheet,
} from "react-native";
import StatusBadge from "./StatusBadge";
import SourceBadge from "./SourceBadge";
import AiBadge from "./AiBadge";
import SymbolBadge from "./SymbolBadge";
import { theme } from "@/utils/theme";
import type { TradeRecord } from "@/utils/types";
import {
  formatBlotterLeg,
  formatBlotterMoney,
  formatBlotterStrike,
  formatBlotterSymbol,
  formatClose,
  formatShortTime,
  predictedMaxWinPnl,
  roundToDecimals,
  tradeBlotterAiBadge,
} from "./utils";
import { useTradeBlotterCol } from "./useTradeBlotterCol";
import { tradeBlotterRowSkeleton } from "./styles";

interface TradeRowProps {
  trade: TradeRecord;
  aiConfidenceThreshold?: number;
  /** Alternating inset background for readability. */
  zebra?: boolean;
  isLast?: boolean;
}

const TradeRow: FC<TradeRowProps> = ({
  trade,
  aiConfidenceThreshold,
  zebra = false,
  isLast = false,
}) => {
  const col = useTradeBlotterCol();
  const maxWin = predictedMaxWinPnl(trade);
  const aiBadge = tradeBlotterAiBadge(trade, aiConfidenceThreshold);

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
      <View style={[col("ticker"), styles.symCol]}>
        <SymbolBadge symbol={formatBlotterSymbol(trade.ticker)} />
      </View>
      <Text style={[styles.cellStrike, col("strike")]} numberOfLines={1}>
        {formatBlotterStrike(trade.title)}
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
      <View style={[col("source"), styles.badgeCol]}>
        <SourceBadge source={trade.external === true ? "ext" : "bot"} />
      </View>
      <View style={[col("ai"), styles.badgeCol]}>
        <AiBadge outcome={aiBadge.outcome} label={aiBadge.label} />
      </View>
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
    alignItems: "flex-start",
    justifyContent: "center",
  },
  badgeCol: {
    alignItems: "flex-start",
    justifyContent: "center",
  },
  symCol: {
    alignItems: "flex-start",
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
  cellMuted: {
    color: theme.textSubtle,
    fontSize: 10,
    fontFamily: "monospace",
    textAlign: "left",
  },
  cellNum: {
    color: theme.textMuted,
    fontSize: 10,
    textAlign: "left",
    fontFamily: "monospace",
  },
  cellStrike: {
    color: theme.textMuted,
    fontSize: 10,
    fontFamily: "monospace",
    textAlign: "left",
  },
  cellEdge: {
    color: theme.successMuted,
    fontSize: 10,
    textAlign: "left",
    fontFamily: "monospace",
  },
  tradePnl: {
    fontWeight: "700",
  },
});
