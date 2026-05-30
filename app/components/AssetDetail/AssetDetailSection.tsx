import React, { memo, type FC, type ReactNode } from "react";
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import { theme } from "../../utils/theme";
import { assetDetailStyles } from "./assetDetailStyles";

type SectionVariant = "default" | "accent" | "hero";

export type AssetDetailSectionProps = {
  title: string;
  icon?: keyof typeof Ionicons.glyphMap;
  subtitle?: string;
  right?: ReactNode;
  variant?: SectionVariant;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const AssetDetailSection: FC<AssetDetailSectionProps> = ({
  title,
  icon,
  subtitle,
  right,
  variant = "default",
  children,
  style,
}) => {
  const shell = (
    <View
      style={[
        assetDetailStyles.sectionShell,
        variant === "accent" && assetDetailStyles.sectionShellAccent,
        style,
      ]}
    >
      <View style={assetDetailStyles.sectionInner}>
        <View style={assetDetailStyles.sectionHeader}>
          <View style={assetDetailStyles.sectionHeaderLeft}>
            {icon ? (
              <View style={assetDetailStyles.sectionIconWrap}>
                <Ionicons name={icon} size={15} color={theme.accent} />
              </View>
            ) : null}
            <Text style={assetDetailStyles.sectionTitle}>{title}</Text>
          </View>
          {right}
        </View>
        {subtitle ? (
          <Text style={assetDetailStyles.sectionSubtitle}>{subtitle}</Text>
        ) : null}
        {children}
      </View>
    </View>
  );

  if (variant !== "hero") return shell;

  return (
    <LinearGradient
      colors={[
        "rgba(129, 140, 248, 0.14)",
        "rgba(18, 21, 28, 0.98)",
        theme.panel,
      ]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[assetDetailStyles.sectionShell, styles.heroGradient]}
    >
      <View style={assetDetailStyles.sectionInner}>
        <View style={assetDetailStyles.sectionHeader}>
          <View style={assetDetailStyles.sectionHeaderLeft}>
            {icon ? (
              <View style={[assetDetailStyles.sectionIconWrap, styles.heroIcon]}>
                <Ionicons name={icon} size={16} color={theme.accentBright} />
              </View>
            ) : null}
            <View>
              <Text style={styles.heroEyebrow}>{title}</Text>
            </View>
          </View>
          {right}
        </View>
        {subtitle ? (
          <Text style={[assetDetailStyles.sectionSubtitle, styles.heroSub]}>
            {subtitle}
          </Text>
        ) : null}
        {children}
      </View>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  heroGradient: {
    borderColor: theme.accentBorderStrong,
  },
  heroIcon: {
    backgroundColor: "rgba(129, 140, 248, 0.22)",
  },
  heroEyebrow: {
    color: theme.textSubtle,
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  heroSub: {
    marginTop: -6,
  },
});

export default memo(AssetDetailSection);
