import React, { memo, type ReactNode } from "react";
import { View, Text } from "react-native";
import { styles } from "./styles";

interface AiSubSectionProps {
  title: string;
  children: ReactNode;
}

/** Grouped block inside AI model metrics for clearer scan and spacing. */
export const AiSubSection = memo(function AiSubSection({
  title,
  children,
}: AiSubSectionProps) {
  return (
    <View style={styles.aiSubSection}>
      <Text style={styles.aiSubSectionTitle}>{title}</Text>
      {children}
    </View>
  );
});
