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
      <Text
        style={[styles.headerLabel, col("yes"), styles.right]}
      >
        YES
      </Text>
      <Text style={[styles.headerLabel, col("no"), styles.right]}>
        NO
      </Text>
      <Text
        style={[styles.headerLabel, col("edge"), styles.right]}
      >
        Edge
      </Text>
      <Text
        style={[styles.headerLabel, col("cost"), styles.right]}
      >
        Cost
      </Text>
      <Text
        style={[styles.headerLabel, col("source"), styles.right]}
      >
        Src
      </Text>
      <View style={[col("ai"), styles.badgeCol]}>
        <Text style={[styles.headerLabel, styles.right]}>AI</Text>
      </View>
      <Text
        style={[styles.headerLabel, col("pnl"), styles.right]}
      >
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
  },
  right: {
    textAlign: "right",
  },
  statusCol: {
    alignItems: "flex-end",
    justifyContent: "center",
  },
  badgeCol: {
    alignItems: "flex-end",
    justifyContent: "center",
  },
});
