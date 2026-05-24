import { View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { FC, memo } from "react";
import { BLOTTER_MOBILE_LAYOUT_MAX_WIDTH } from "./constants";
import { tradeBlotterColLayout, type TradeBlotterColKey } from "./utils";
import { theme } from "@/utils/theme";
import { tradeBlotterRowSkeleton } from "./styles";

const ColumnHeaders: FC = () => {
  const { width: windowW } = useWindowDimensions();
  const mobileCols = windowW < BLOTTER_MOBILE_LAYOUT_MAX_WIDTH;
  const col = (key: TradeBlotterColKey) =>
    tradeBlotterColLayout(key, { mobile: mobileCols });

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
      <Text style={[styles.headerLabel, col("title")]}>
        Market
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
        style={[styles.headerLabel, col("fees"), styles.right]}
      >
        Fee
      </Text>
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
});
