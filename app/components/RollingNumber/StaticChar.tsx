import React, { memo } from "react";
import { Text, type StyleProp, type TextStyle } from "react-native";
import { styles } from "./styles";

type StaticCharProps = {
  char: string;
  rowHeight: number;
  textStyle?: StyleProp<TextStyle>;
};

function StaticChar({
  char,
  rowHeight,
  textStyle,
}: StaticCharProps) {
  return (
    <Text style={[styles.digitText, { lineHeight: rowHeight }, textStyle]}>
      {char}
    </Text>
  );
}

export default memo(StaticChar);
