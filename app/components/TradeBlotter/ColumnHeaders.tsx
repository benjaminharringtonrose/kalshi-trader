import { View, Text, StyleSheet } from "react-native";
import { tradeBlotterColLayout } from "./utils";
import { theme } from "@/utils/theme";
import { FC, memo } from "react";

const ColumnHeaders: FC = () => {
  return (
    <View style={[styles.tradeRow, styles.headerRow]}>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("opened")]}>
        Open
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("ticker")]}>
        Ticker
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("title")]}>
        Market
      </Text>
      <Text style={[styles.headerLabel, tradeBlotterColLayout("close")]}>
        Closes
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("yes"),
          styles.cellRight,
        ]}
      >
        YES
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("no"),
          styles.cellRight,
        ]}
      >
        NO
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("edge"),
          styles.cellRight,
        ]}
      >
        Edge
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("cost"),
          styles.cellRight,
        ]}
      >
        Cost
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("fees"),
          styles.cellRight,
        ]}
      >
        Fee
      </Text>
      <Text
        style={[
          styles.headerLabel,
          tradeBlotterColLayout("pnl"),
          styles.cellRight,
        ]}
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
  headerRow: {
    borderBottomColor: theme.borderStrong,
    paddingVertical: 6,
  },
  headerLabel: {
    color: theme.textSubtle,
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  cellRight: {
    textAlign: "right",
  },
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
});
