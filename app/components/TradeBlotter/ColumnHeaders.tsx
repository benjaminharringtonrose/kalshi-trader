import { View, Text, StyleSheet } from "react-native";
import { FC, memo } from "react";
import { useTradeBlotterCol } from "./useTradeBlotterCol";
import { theme } from "@/utils/theme";
import { tradeBlotterRowSkeleton } from "./styles";

const ColumnHeaders: FC = () => {
  const col = useTradeBlotterCol();

  return (
    <View
      style={[
        tradeBlotterRowSkeleton.row,
        tradeBlotterRowSkeleton.headerRow,
      ]}
    >
      <Text style={[styles.headerLabel, col("opened")]}>
        Opened
      </Text>
      <Text
        style={[styles.headerLabel, col("ticker")]}
        accessibilityLabel="Ticker"
      >
        SYM
      </Text>
      <Text style={[styles.headerLabel, col("strike")]}>
        Strike
      </Text>
      <Text style={[styles.headerLabel, col("close")]}>
        Closes
      </Text>
      <Text style={[styles.headerLabel, col("yes")]}>
        YES
      </Text>
      <Text style={[styles.headerLabel, col("no")]}>
        NO
      </Text>
      <Text style={[styles.headerLabel, col("edge")]}>
        Edge
      </Text>
      <Text style={[styles.headerLabel, col("cost")]}>
        Cost
      </Text>
      <Text style={[styles.headerLabel, col("source")]}>
        Src
      </Text>
      <View style={[col("ai"), styles.badgeCol]}>
        <Text style={styles.headerLabel}>AI</Text>
      </View>
      <Text style={[styles.headerLabel, col("pnl")]}>
        P&L
      </Text>
      <View style={[col("status"), styles.statusCol]}>
        <Text style={styles.headerLabel}>Status</Text>
      </View>
    </View>
  );
};

export default memo(ColumnHeaders);

const styles = StyleSheet.create({
  headerLabel: {
    color: theme.textSlate400,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 1.1,
    fontFamily: "monospace",
    textTransform: "uppercase",
    textAlign: "left",
  },
  statusCol: {
    alignItems: "flex-start",
    justifyContent: "center",
  },
  badgeCol: {
    alignItems: "flex-start",
    justifyContent: "center",
  },
});
