import { View, Text, StyleSheet } from "react-native";
import { FC, memo } from "react";
import { tradeBlotterColLayout } from "./utils";
import { theme } from "@/utils/theme";
import { tradeBlotterRowSkeleton } from "./styles";

const ColumnHeaders: FC = () => {
  return (
    <View
      style={[
        tradeBlotterRowSkeleton.row,
        tradeBlotterRowSkeleton.headerRow,
      ]}
    >
      <Text style={[styles.headerLabel, tradeBlotterColLayout("opened")]}>
        Opened
      </Text>
      <Text
        style={[styles.headerLabel, tradeBlotterColLayout("ticker")]}
        accessibilityLabel="Ticker"
      >
        SYM
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("title")]}>
        Market
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("close")]}>
        Closes
      </Text>
      <Text
        style={[styles.headerLabel, tradeBlotterColLayout("yes"), styles.right]}
      >
        YES
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("no"), styles.right]}>
        NO
      </Text>
      <Text
        style={[styles.headerLabel, tradeBlotterColLayout("edge"), styles.right]}
      >
        Edge
      </Text>
      <Text
        style={[styles.headerLabel, tradeBlotterColLayout("cost"), styles.right]}
      >
        Cost
      </Text>
      <Text
        style={[styles.headerLabel, tradeBlotterColLayout("fees"), styles.right]}
      >
        Fee
      </Text>
      <Text
        style={[styles.headerLabel, tradeBlotterColLayout("pnl"), styles.right]}
      >
        P&L
      </Text>
      <View style={[tradeBlotterColLayout("status"), styles.statusCol]}>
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
