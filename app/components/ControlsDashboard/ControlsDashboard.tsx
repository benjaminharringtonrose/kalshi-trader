import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  PanResponder,
  LayoutChangeEvent,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from "react-native";
import HapticPressable from "../HapticPressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSelector } from "react-redux";
import type { RootState } from "../../store/store";
import {
  useControlsDashboard,
  DASHBOARD_SCOPE_OPTIONS,
  type SectionKey,
} from "../../hooks/useControlsDashboard";
import {
  CASH_LIMIT_KEYS,
  POSITION_LIMIT_KEYS,
  TIME_WINDOW_KEYS,
  ENTRY_GUARD_KEYS,
  ENTRY_PRICE_KEYS,
  POSITION_SIZING_SLIDER_KEYS,
} from "./panelKeys";
import {
  SCAN_MARKET_ROWS,
  normalizeCryptoPrefixes,
} from "../../lib/scanMarkets";
import { theme } from "../../lib/theme";
import {
  MAX_LOSS_STREAK_AUTO_RESUME_HOURS,
  normalizeEntryHoursEt,
  entryHoursEqual,
  formatEtHourLabel,
  clamp,
  snapToStep,
} from "../utils/controlsDashboard";

/** Align with app theme — single palette for controls UI. */
const C_ACCENT = theme.accent;
const C_ACCENT_DIM = theme.accentDim;
const C_SURFACE = theme.panel;
const C_SURFACE_ELEVATED = theme.card;
const C_BORDER = theme.border;
const C_BORDER_STRONG = theme.borderStrong;
const C_ACCENT_MUTED = theme.accentMutedBgAlt;
const C_TRACK = theme.progressTrack;
const C_OVERLAY = theme.overlayMedium;

interface ControlDef {
  key:
    | "maxPositionSize"
    | "maxOpenPositions"
    | "dailyLossLimit"
    | "totalCapitalLimit"
    | "minMinutesAfterOpen"
    | "minMinutesBeforeClose"
    | "maxMinutesToClose"
    | "minStrikeDistancePct"
    | "autoStrikeDistanceAtrMultiple"
    | "maxSpread"
    | "maxDirectionalSpread"
    | "minDisplacement"
    | "minTrendStrength"
    | "volumeMinTrendForEntry"
    | "rsiExhaustionMaxEntry15mYes"
    | "topUpCooldownSec"
    | "topUpMinCyclesSinceOpen"
    | "topUpMinMinutesSinceFirstOpen"
    | "topUpMaxMinutesToClose"
    | "topUpMaxCount"
    | "topUpEdgeMultiplier"
    | "topUpTrendMultiplier"
    | "topUpMinSpotVsStrikePct"
    | "earlyTakeProfitPrice"
    | "earlyTakeProfitMinMinutesLeft"
    | "earlyTakeProfitMaxSpotDistancePct"
    | "earlyCutLossPrice"
    | "earlyCutLossMinMinutesLeft"
    | "stopLossPct"
    | "stopLossSpotProximityPct"
    | "highEdgeDeferMinEdgePct"
    | "highEdgeDeferMaxMarketAgeMinutes"
    | "highEdgeDeferMinSpread"
    | "highEdgeDeferThinHistoryExtraSnapshots"
    | "positionSizingTrendWeight"
    | "positionSizingSpreadRef"
    | "minEntryImpliedAsk"
    | "maxEntryImpliedAsk"
    | "cheapEntryMaxImpliedAsk"
    | "cheapEntryMinEdgeMultiplier"
    | "cheapEntryMinTrendStrengthMultiplier"
    | "entryHoursStrictMinStrikeDistancePct"
    | "lossStreakMinLosses"
    | "lossStreakWindowMinutes"
    | "lossStreakMaxLossAmount"
    | "lossStreakAutoResumeAfterHours"
    | "aiModelConfidenceThreshold"
    | "aiModelConfidenceLowerBound"
    | "aiModelConfidenceUpperBound"
    | "aiDecisionMultiplier";
  label: string;
  sublabel?: string;
  min: number;
  max: number;
  step: number;
  prefix: string;
  suffix?: string;
  decimals?: number;
}

const RISK_CONTROLS: ControlDef[] = [
  {
    key: "maxPositionSize",
    label: "Max Position Size",
    min: 5,
    max: 500,
    step: 5,
    prefix: "$",
  },
  {
    key: "maxOpenPositions",
    label: "Max Open Positions",
    min: 1,
    max: 20,
    step: 1,
    prefix: "",
  },
  {
    key: "dailyLossLimit",
    label: "Daily Loss Limit",
    min: 10,
    max: 5000,
    step: 10,
    prefix: "$",
  },
  {
    key: "totalCapitalLimit",
    label: "Total Capital Limit",
    min: 50,
    max: 5000,
    step: 25,
    prefix: "$",
  },
  {
    key: "lossStreakMinLosses",
    label: "Min losing trades",
    sublabel: "Pause when this many settled losses occur inside the window.",
    min: 1,
    max: 20,
    step: 1,
    prefix: "",
  },
  {
    key: "lossStreakWindowMinutes",
    label: "Rolling window",
    min: 5,
    max: 1440,
    step: 5,
    prefix: "",
    suffix: " min",
  },
  {
    key: "lossStreakMaxLossAmount",
    label: "Max rolling loss",
    sublabel: "Pause when cumulative losses in the window reach this amount.",
    min: 5,
    max: 1000,
    step: 5,
    prefix: "$",
  },
  {
    key: "lossStreakAutoResumeAfterHours",
    label: "Auto-resume after",
    sublabel:
      "If paused by loss-streak only, resume after this many hours (0 = off). Respects entry-hour rules.",
    min: 0,
    max: MAX_LOSS_STREAK_AUTO_RESUME_HOURS,
    step: 1,
    prefix: "",
    suffix: " h",
  },
  {
    key: "aiModelConfidenceThreshold",
    label: "Decision threshold",
    sublabel:
      "Inside decision bounds, predictions at or above this win-probability are treated as WIN.",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "aiModelConfidenceLowerBound",
    label: "Decision lower bound",
    sublabel:
      "Predictions at or below this win-probability are labeled LOSS. Global only.",
    min: 0.01,
    max: 0.98,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "aiModelConfidenceUpperBound",
    label: "Decision upper bound",
    sublabel:
      "Predictions at or above this win-probability are labeled WIN and can pass AI gating. Global only.",
    min: 0.02,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "aiDecisionMultiplier",
    label: "Decision size multiplier",
    sublabel:
      "Scales contracts when the model predicts an in-band win (1× = off). Respects depth, max size, and risk.",
    min: 0.25,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "minMinutesAfterOpen",
    label: "Min minutes after open",
    sublabel: "Wait after the 15m period opens before allowing entry.",
    min: 0,
    max: 14,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "minMinutesBeforeClose",
    label: "Min minutes before close",
    sublabel:
      "Skip entry when fewer than this many minutes remain. Use 0 to allow entries until close.",
    min: 0,
    max: 14,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "maxMinutesToClose",
    label: "Max minutes to close",
    sublabel: "Only enter when at most this many minutes remain (15m window).",
    min: 1,
    max: 15,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "minStrikeDistancePct",
    label: "Min Strike Distance",
    sublabel:
      "Require spot to be this far past strike in trade direction before entry.",
    min: 0,
    max: 1,
    step: 0.01,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
  {
    key: "entryHoursStrictMinStrikeDistancePct",
    label: "Strict Min Strike Distance",
    sublabel:
      "When strict mode is enabled for toggled ET hours, effective min strike distance becomes max(base, this).",
    min: 0,
    max: 2,
    step: 0.05,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
  {
    key: "autoStrikeDistanceAtrMultiple",
    label: "Auto Strike Distance (ATR ×)",
    sublabel:
      "When Auto Strike Distance is on: effective min = max(Min Strike Distance, this × ATR%). Requires Coinbase.",
    min: 0.25,
    max: 3,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "maxSpread",
    label: "Max Spread (combined)",
    sublabel:
      "Used when max directional spread is 0: blocks when combined YES+NO implied spread is too wide.",
    min: 0,
    max: 0.6,
    step: 0.005,
    prefix: "",
    decimals: 3,
  },
  {
    key: "maxDirectionalSpread",
    label: "Max Directional Spread",
    sublabel:
      "If > 0, entry uses one-sided spread (implied ask − best bid on the leg you buy) instead of combined max spread. Set 0 for legacy combined-only mode.",
    min: 0,
    max: 0.25,
    step: 0.005,
    prefix: "",
    decimals: 3,
  },
  {
    key: "minDisplacement",
    label: "Min Displacement",
    sublabel:
      "Require minimum net move across recent snapshots to validate momentum.",
    min: 0,
    max: 0.05,
    step: 0.001,
    prefix: "",
    decimals: 3,
  },
  {
    key: "minTrendStrength",
    label: "Min Trend Strength",
    sublabel:
      "Require implied YES up/down strength to be at least this (0–1) before entry.",
    min: 0,
    max: 1,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "volumeMinTrendForEntry",
    label: "Min volume trend (Coinbase)",
    sublabel:
      "Recent 3m vs prior 3m spot volume ratio; entries skip when below this. 0 = off.",
    min: 0,
    max: 3,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "rsiExhaustionMaxEntry15mYes",
    label: "15m YES RSI cap",
    sublabel:
      "Blocks YES entries on 15m crypto when Coinbase RSI is above this (overbought). Non-15m YES still uses global cap (78). 0 = off.",
    min: 0,
    max: 95,
    step: 1,
    prefix: "",
    decimals: 0,
  },
  {
    key: "minEntryImpliedAsk",
    label: "Min entry implied ask",
    sublabel:
      "Directional: chosen leg implied ask must be at least this (upper band below).",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "maxEntryImpliedAsk",
    label: "Max entry implied ask",
    sublabel:
      "Directional: chosen leg implied ask must be at most this (cheap band uses separate caps).",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "cheapEntryMaxImpliedAsk",
    label: "Cheap entry max implied ask",
    sublabel:
      "Below this (and ≥ min entry) requires higher edge and trend; 0 = off.",
    min: 0,
    max: 0.99,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "cheapEntryMinEdgeMultiplier",
    label: "Cheap entry edge multiplier",
    sublabel:
      "When in cheap band, min edge is minEdgePct × this (vs global min edge).",
    min: 0.01,
    max: 5,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "cheapEntryMinTrendStrengthMultiplier",
    label: "Cheap entry trend multiplier",
    sublabel: "When in cheap band, min trend strength is base × this.",
    min: 1,
    max: 3,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "positionSizingTrendWeight",
    label: "Trend vs spread weight",
    sublabel:
      "In Trend+spread mode: blend weight on trend strength (rest is inverse combined spread).",
    min: 0,
    max: 1,
    step: 0.05,
    prefix: "",
    decimals: 2,
  },
  {
    key: "positionSizingSpreadRef",
    label: "Spread ref (maxSpread=0)",
    sublabel:
      "When Max Spread is 0, normalizes combined spread for sizing (tighter book → larger size).",
    min: 0.02,
    max: 0.5,
    step: 0.01,
    prefix: "",
    decimals: 3,
  },
];

const RISK_CONTROL_MAP = new Map(RISK_CONTROLS.map((def) => [def.key, def]));

const ET_HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);

const HIGH_EDGE_DEFER_CONTROLS: ControlDef[] = [
  {
    key: "highEdgeDeferMinEdgePct",
    label: "Min Edge To Defer",
    min: 0,
    max: 80,
    step: 1,
    prefix: "",
    suffix: "%",
  },
  {
    key: "highEdgeDeferMaxMarketAgeMinutes",
    label: "Only If Open < (min)",
    min: 0,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "highEdgeDeferMinSpread",
    label: "Wide Spread If ≥",
    min: 0,
    max: 0.25,
    step: 0.01,
    prefix: "",
    decimals: 2,
  },
  {
    key: "highEdgeDeferThinHistoryExtraSnapshots",
    label: "Thin History Buffer",
    min: 0,
    max: 15,
    step: 1,
    prefix: "",
    suffix: " snaps",
  },
];

const EARLY_TP_CONTROLS: ControlDef[] = [
  {
    key: "earlyTakeProfitPrice",
    label: "Bid Threshold",
    min: 0.8,
    max: 0.99,
    step: 0.01,
    prefix: "$",
    decimals: 2,
  },
  {
    key: "earlyTakeProfitMinMinutesLeft",
    label: "Min Minutes Left",
    min: 1,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "earlyTakeProfitMaxSpotDistancePct",
    label: "Max Spot Distance",
    min: 0.01,
    max: 1.0,
    step: 0.01,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
];

const STOP_LOSS_CONTROLS: ControlDef[] = [
  {
    key: "stopLossPct",
    label: "Stop Loss (ROI %)",
    min: 0,
    max: 50,
    step: 1,
    prefix: "",
    suffix: "%",
  },
  {
    key: "stopLossSpotProximityPct",
    label: "SL Spot Proximity",
    min: 0,
    max: 2,
    step: 0.05,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
];

const TOP_UP_CONTROLS: ControlDef[] = [
  {
    key: "topUpCooldownSec",
    label: "Cooldown Between Top-Ups",
    min: 0,
    max: 600,
    step: 5,
    prefix: "",
    suffix: " s",
  },
  {
    key: "topUpMinCyclesSinceOpen",
    label: "Min Cycles Since Open",
    min: 0,
    max: 50,
    step: 1,
    prefix: "",
  },
  {
    key: "topUpMinMinutesSinceFirstOpen",
    label: "Min Minutes Since First Open",
    min: 0,
    max: 60,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "topUpMaxMinutesToClose",
    label: "Top-Up Only Within (min to close)",
    min: 0,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "topUpMaxCount",
    label: "Max Top-Ups / Position",
    min: 0,
    max: 10,
    step: 1,
    prefix: "",
  },
  {
    key: "topUpEdgeMultiplier",
    label: "Edge Multiplier",
    min: 1,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "topUpTrendMultiplier",
    label: "Trend Multiplier",
    min: 1,
    max: 3,
    step: 0.05,
    prefix: "",
    suffix: "×",
    decimals: 2,
  },
  {
    key: "topUpMinSpotVsStrikePct",
    label: "Min % From Strike",
    min: 0,
    max: 2,
    step: 0.05,
    prefix: "",
    suffix: "%",
    decimals: 2,
  },
];

const EARLY_CL_CONTROLS: ControlDef[] = [
  {
    key: "earlyCutLossPrice",
    label: "Bid Threshold",
    min: 0.01,
    max: 0.2,
    step: 0.01,
    prefix: "$",
    decimals: 2,
  },
  {
    key: "earlyCutLossMinMinutesLeft",
    label: "Min Minutes Left",
    min: 1,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
];

function CustomSlider({
  value,
  min,
  max,
  step,
  onValueChange,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (v: number) => void;
  disabled?: boolean;
}) {
  const trackWidth = useRef(0);
  const fraction = (clamp(value, min, max) - min) / (max - min);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        const x = evt.nativeEvent.locationX;
        const raw = min + (x / trackWidth.current) * (max - min);
        onValueChange(snapToStep(clamp(raw, min, max), step, min));
      },
      onPanResponderMove: (evt) => {
        const x = evt.nativeEvent.locationX;
        const raw = min + (x / trackWidth.current) * (max - min);
        onValueChange(snapToStep(clamp(raw, min, max), step, min));
      },
    }),
  ).current;

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    trackWidth.current = e.nativeEvent.layout.width;
  }, []);

  const handleWebClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
      const x = e.clientX - rect.left;
      const raw = min + (x / rect.width) * (max - min);
      onValueChange(snapToStep(clamp(raw, min, max), step, min));
    },
    [min, max, step, onValueChange],
  );

  if (Platform.OS === "web") {
    return (
      <div
        onClick={disabled ? undefined : (handleWebClick as any)}
        style={{
          height: 28,
          justifyContent: "center",
          display: "flex",
          alignItems: "center",
          cursor: disabled ? "default" : "pointer",
          position: "relative",
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <div
          style={{
            width: "100%",
            height: 6,
            backgroundColor: theme.controlPad,
            borderRadius: 3,
            position: "relative",
          }}
        >
          <div
            style={{
              width: `${fraction * 100}%`,
              height: "100%",
              backgroundColor: theme.accentDim,
              borderRadius: 3,
            }}
          />
          <div
            style={{
              position: "absolute",
              left: `${fraction * 100}%`,
              top: "50%",
              transform: "translate(-50%, -50%)",
              width: 18,
              height: 18,
              borderRadius: 999,
              backgroundColor: theme.controlLightSurface,
              border: `2px solid ${theme.accentDim}`,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <View
      style={[styles.sliderTrackOuter, disabled && { opacity: 0.45 }]}
      onLayout={onLayout}
      {...(disabled ? {} : panResponder.panHandlers)}
    >
      <View style={styles.sliderTrackBg}>
        <View
          style={[styles.sliderTrackFill, { width: `${fraction * 100}%` }]}
        />
      </View>
      <View style={[styles.sliderThumb, { left: `${fraction * 100}%` }]} />
    </View>
  );
}

function ControlRow({
  def,
  value,
  savedValue,
  onChange,
  disabled,
}: {
  def: ControlDef;
  value: number;
  savedValue: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const isDirty = value !== savedValue;
  const [editing, setEditing] = useState(false);
  const [inputText, setInputText] = useState(String(value));

  useEffect(() => {
    if (!editing) setInputText(String(value));
  }, [value, editing]);

  useEffect(() => {
    if (disabled && editing) setEditing(false);
  }, [disabled, editing]);

  const commitText = () => {
    setEditing(false);
    const parsed = Number(inputText);
    if (!Number.isNaN(parsed)) {
      onChange(snapToStep(clamp(parsed, def.min, def.max), def.step, def.min));
    } else {
      setInputText(String(value));
    }
  };

  return (
    <View style={styles.controlRow}>
      <View style={styles.controlHeader}>
        <View style={styles.controlTitleWrap}>
          <Text style={styles.controlLabel}>{def.label}</Text>
          {def.sublabel ? (
            <Text style={styles.controlSubLabel}>{def.sublabel}</Text>
          ) : null}
        </View>
        {isDirty && <View style={styles.dirtyDot} />}
        <View style={styles.controlValueBox}>
          {editing && !disabled ? (
            <TextInput
              style={[
                styles.controlValueInput,
                isDirty && styles.controlValueDirty,
              ]}
              value={inputText}
              onChangeText={setInputText}
              onBlur={commitText}
              onSubmitEditing={commitText}
              keyboardType="numeric"
              selectTextOnFocus
              autoFocus
            />
          ) : (
            <HapticPressable
              onPress={() => !disabled && setEditing(true)}
              disabled={disabled}
            >
              <Text
                style={[
                  styles.controlValue,
                  isDirty && styles.controlValueDirty,
                ]}
              >
                {def.prefix}
                {def.decimals != null ? value.toFixed(def.decimals) : value}
                {def.suffix ?? ""}
              </Text>
            </HapticPressable>
          )}
        </View>
      </View>
      <View style={styles.controlBody}>
        <View style={styles.sliderContainer}>
          <CustomSlider
            value={value}
            min={def.min}
            max={def.max}
            step={def.step}
            onValueChange={onChange}
            disabled={disabled}
          />
        </View>
      </View>
      <View style={styles.rangeLabelRow}>
        <Text style={styles.rangeLabel}>
          {def.prefix}
          {def.decimals != null ? def.min.toFixed(def.decimals) : def.min}
          {def.suffix ?? ""}
        </Text>
        <Text style={styles.rangeLabel}>
          {def.prefix}
          {def.decimals != null ? def.max.toFixed(def.decimals) : def.max}
          {def.suffix ?? ""}
        </Text>
      </View>
    </View>
  );
}

function SectionFoldHeader({
  title,
  expanded,
  onToggle,
  nested,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  nested?: boolean;
}) {
  return (
    <HapticPressable
      style={[
        styles.sectionFoldHeader,
        expanded && styles.sectionFoldHeaderExpanded,
        nested && styles.sectionFoldHeaderNested,
      ]}
      onPress={onToggle}
    >
      <Ionicons
        name={expanded ? "chevron-down" : "chevron-forward"}
        size={nested ? 12 : 14}
        color={nested ? theme.textSlate500 : C_ACCENT_DIM}
      />
      <Text
        style={[styles.sectionFoldTitle, nested && styles.sectionFoldTitleNested]}
      >
        {title}
      </Text>
    </HapticPressable>
  );
}

export default function ControlsDashboard() {
  const { width: viewportWidth } = useWindowDimensions();
  const useMobileHeaderLayout = viewportWidth <= 430;
  const cfg = useSelector((s: RootState) => s.bot.config);
  const {
    isLoading,
    editingScope,
    locked,
    setLocked,
    sectionsOpen,
    toggleSection,
    local,
    setLocal,
    setUserEdited,
    savedValues,
    isGlobalScope,
    cashLimitsDirty,
    timeWindowsDirty,
    disabledHoursDirty,
    strictHoursConfigDirty,
    impliedAskSectionDirty,
    entryGuardsDirty,
    highEdgeDeferSectionDirty,
    positionSizingSectionDirty,
    topUpSectionDirty,
    scanMarketsDirty,
    stopLossSectionDirty,
    aiModelDirty,
    positionRulesSectionDirty,
    hasChanges,
    handleSave,
    handleRevert,
    handleLockPress,
    update,
    selectMarketScope,
  } = useControlsDashboard(cfg);

  const scopeChips = DASHBOARD_SCOPE_OPTIONS.map((opt) => {
    const selected = editingScope === opt.scope;
    return (
      <HapticPressable
        key={opt.scope}
        style={[styles.scopeChip, selected && styles.scopeChipSelected]}
        onPress={() => selectMarketScope(opt.scope)}
      >
        <Text
          style={[
            styles.scopeChipLabel,
            selected && styles.scopeChipLabelSelected,
          ]}
        >
          {opt.label}
        </Text>
      </HapticPressable>
    );
  });

  return (
    <View style={styles.container}>
      <View style={styles.heroCard}>
        <View style={styles.heroAccent} />
        <View style={styles.heroInner}>
          <View
            style={[
              styles.titleRow,
              useMobileHeaderLayout && styles.titleRowMobile,
            ]}
          >
            <View style={[styles.sectionFoldHeader, styles.dashboardTitleFold]}>
              <View style={styles.heroTitleRow}>
                <View style={styles.heroIconWrap}>
                  <Ionicons name="options" size={16} color={C_ACCENT} />
                </View>
                <View style={styles.heroTitleTextCol}>
                  <Text style={styles.heroKicker}>RUNTIME</Text>
                  <Text style={styles.heroTitle}>CONTROLS</Text>
                </View>
              </View>
            </View>
            {useMobileHeaderLayout ? (
              <HapticPressable
                style={[
                  styles.lockBtn,
                  !locked && styles.lockBtnUnlocked,
                  useMobileHeaderLayout && styles.lockBtnMobile,
                ]}
                onPress={handleLockPress}
              >
                <Ionicons
                  name={locked ? "lock-closed" : "lock-open"}
                  size={14}
                  color={locked ? theme.textSlate400 : theme.warning}
                />
                <Text
                  style={[styles.lockLabel, !locked && styles.lockLabelUnlocked]}
                >
                  {locked ? "Locked" : "Unlocked"}
                </Text>
              </HapticPressable>
            ) : (
              <View style={styles.titleActions}>
                {!locked && <View style={styles.scopeRow}>{scopeChips}</View>}
                <HapticPressable
                  style={[styles.lockBtn, !locked && styles.lockBtnUnlocked]}
                  onPress={handleLockPress}
                >
                  <Ionicons
                    name={locked ? "lock-closed" : "lock-open"}
                    size={14}
                    color={locked ? theme.textSlate400 : theme.warning}
                  />
                  <Text
                    style={[
                      styles.lockLabel,
                      !locked && styles.lockLabelUnlocked,
                    ]}
                  >
                    {locked ? "Locked" : "Unlocked"}
                  </Text>
                </HapticPressable>
              </View>
            )}
          </View>
          {useMobileHeaderLayout && !locked && (
            <View style={[styles.scopeRow, styles.scopeRowMobileBelow]}>
              {scopeChips}
            </View>
          )}
          <Text style={styles.heroHint}>
            {locked
              ? "Unlock to edit. Changes apply after Save."
              : "Expand a section, adjust sliders, then Save — or Revert."}
          </Text>
        </View>
      </View>

      <>
          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="CASH LIMITS"
                    expanded={sectionsOpen.cashLimits}
                    onToggle={() => toggleSection("cashLimits")}
                  />
                </View>
                {sectionsOpen.cashLimits && cashLimitsDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.cashLimits &&
                CASH_LIMIT_KEYS.map((key) => {
                  const def = RISK_CONTROL_MAP.get(key);
                  if (!def) return null;
                  return (
                    <ControlRow
                      key={def.key}
                      def={def}
                      value={local[def.key]}
                      savedValue={savedValues[def.key]}
                      onChange={update(def.key)}
                      disabled={locked}
                    />
                  );
                })}
            </View>
          )}

          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="TIME WINDOWS"
                    expanded={sectionsOpen.timeWindows}
                    onToggle={() => toggleSection("timeWindows")}
                  />
                </View>
                {sectionsOpen.timeWindows && timeWindowsDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.timeWindows && (
                <Text style={styles.scanMarketsHint}>
                  15m markets: entry timing only. Scanner horizon is fixed (short-term
                  close window).
                </Text>
              )}
              {sectionsOpen.timeWindows &&
                TIME_WINDOW_KEYS.map((key) => {
                  const def = RISK_CONTROL_MAP.get(key);
                  if (!def) return null;
                  return (
                    <ControlRow
                      key={def.key}
                      def={def}
                      value={local[def.key]}
                      savedValue={savedValues[def.key]}
                      onChange={update(def.key)}
                      disabled={locked}
                    />
                  );
                })}
            </View>
          )}

          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="RESTRICTED ENTRY HOURS (ET)"
                    expanded={sectionsOpen.disabledHours}
                    onToggle={() => toggleSection("disabledHours")}
                  />
                </View>
                {sectionsOpen.disabledHours &&
                  (disabledHoursDirty || strictHoursConfigDirty) && (
                    <View style={styles.dirtyDot} />
                  )}
              </View>
              {sectionsOpen.disabledHours && (
                <>
                  <Text style={styles.scanMarketsHint}>
                    Toggled ET hours are blocked by default. Enable strict mode
                    to allow entries in those hours but require a stricter min
                    strike distance.
                  </Text>
                  <View style={styles.sectionToggleRow}>
                    <View style={styles.sectionTitleWithBadge}>
                      <View style={styles.toggleTitleCol}>
                        <Text style={styles.sectionHeaderInline}>
                          Enable strict mode for toggled hours
                        </Text>
                        <Text style={styles.toggleRowSublabel}>
                          Off: toggled hours are fully disabled. On: toggled
                          hours can trade if strict strike distance is met.
                        </Text>
                      </View>
                    </View>
                    <View style={styles.sectionToggleRight}>
                      {local.entryHoursStrictModeEnabled !==
                        savedValues.entryHoursStrictModeEnabled && (
                        <View style={styles.dirtyDot} />
                      )}
                      <HapticPressable
                        style={[
                          styles.toggleTrack,
                          styles.toggleTrackSmall,
                          local.entryHoursStrictModeEnabled &&
                            styles.toggleTrackOn,
                          locked && { opacity: 0.45 },
                        ]}
                        onPress={() => {
                          if (locked) return;
                          setUserEdited(true);
                          setLocal((prev) => ({
                            ...prev,
                            entryHoursStrictModeEnabled:
                              !prev.entryHoursStrictModeEnabled,
                          }));
                        }}
                        disabled={locked}
                      >
                        <View
                          style={[
                            styles.toggleThumb,
                            styles.toggleThumbSmall,
                            local.entryHoursStrictModeEnabled &&
                              styles.toggleThumbSmallOn,
                          ]}
                        />
                      </HapticPressable>
                    </View>
                  </View>
                  {(() => {
                    const def = RISK_CONTROL_MAP.get(
                      "entryHoursStrictMinStrikeDistancePct",
                    );
                    if (!def) return null;
                    return (
                      <ControlRow
                        def={def}
                        value={local.entryHoursStrictMinStrikeDistancePct}
                        savedValue={
                          savedValues.entryHoursStrictMinStrikeDistancePct
                        }
                        onChange={update(def.key)}
                        disabled={locked || !local.entryHoursStrictModeEnabled}
                      />
                    );
                  })()}
                  <View style={styles.scopeRow}>
                    {ET_HOUR_OPTIONS.map((h) => {
                      const selected = local.disabledEntryHoursEt.includes(h);
                      const saved =
                        savedValues.disabledEntryHoursEt.includes(h);
                      return (
                        <HapticPressable
                          key={`et-hour-${h}`}
                          style={[
                            styles.scopeChip,
                            selected && styles.scopeChipSelected,
                            locked && { opacity: 0.45 },
                          ]}
                          onPress={() => {
                            if (locked) return;
                            setUserEdited(true);
                            setLocal((prev) => {
                              const has = prev.disabledEntryHoursEt.includes(h);
                              const next = has
                                ? prev.disabledEntryHoursEt.filter(
                                    (x) => x !== h,
                                  )
                                : [...prev.disabledEntryHoursEt, h];
                              return {
                                ...prev,
                                disabledEntryHoursEt:
                                  normalizeEntryHoursEt(next),
                              };
                            });
                          }}
                          disabled={locked}
                        >
                          <Text
                            style={[
                              styles.scopeChipLabel,
                              selected && styles.scopeChipLabelSelected,
                            ]}
                          >
                            {formatEtHourLabel(h)}
                          </Text>
                          {selected !== saved ? (
                            <View style={styles.dirtyDot} />
                          ) : null}
                        </HapticPressable>
                      );
                    })}
                  </View>
                </>
              )}
            </View>
          )}

          {!isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="ENTRY GUARDS"
                    expanded={sectionsOpen.entryGuards}
                    onToggle={() => toggleSection("entryGuards")}
                  />
                </View>
                {sectionsOpen.entryGuards && entryGuardsDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.entryGuards && (
                <>
                  <Text style={styles.scanMarketsHint}>
                    Auto strike distance uses Coinbase 1m ATR as % of spot (recent
                    volatility). Effective min distance = max(Min Strike Distance,
                    ATR multiple × ATR%). Requires Coinbase enabled. Per-asset
                    overrides below apply to this market prefix (including 15m
                    series).
                  </Text>
                  <View style={styles.sectionToggleRow}>
                    <View style={styles.sectionTitleWithBadge}>
                      <View style={styles.toggleTitleCol}>
                        <Text style={styles.sectionHeaderInline}>
                          Auto strike distance
                        </Text>
                        <Text style={styles.toggleRowSublabel}>
                          Off: fixed Min Strike Distance only. On: also scale with
                          ATR.
                        </Text>
                      </View>
                    </View>
                    <View style={styles.sectionToggleRight}>
                      {local.autoStrikeDistance !==
                        savedValues.autoStrikeDistance && (
                        <View style={styles.dirtyDot} />
                      )}
                      <HapticPressable
                        style={[
                          styles.toggleTrack,
                          styles.toggleTrackSmall,
                          local.autoStrikeDistance && styles.toggleTrackOn,
                          locked && { opacity: 0.45 },
                        ]}
                        onPress={() => {
                          if (locked) return;
                          setUserEdited(true);
                          setLocal((prev) => ({
                            ...prev,
                            autoStrikeDistance: !prev.autoStrikeDistance,
                          }));
                        }}
                        disabled={locked}
                      >
                        <View
                          style={[
                            styles.toggleThumb,
                            styles.toggleThumbSmall,
                            local.autoStrikeDistance && styles.toggleThumbSmallOn,
                          ]}
                        />
                      </HapticPressable>
                    </View>
                  </View>
                  {ENTRY_GUARD_KEYS.map((key) => {
                    const def = RISK_CONTROL_MAP.get(key);
                    if (!def) return null;
                    return (
                      <ControlRow
                        key={def.key}
                        def={def}
                        value={local[def.key]}
                        savedValue={savedValues[def.key]}
                        onChange={update(def.key)}
                        disabled={
                          locked ||
                          (def.key === "autoStrikeDistanceAtrMultiple" &&
                            !local.autoStrikeDistance)
                        }
                      />
                    );
                  })}
                </>
              )}
            </View>
          )}

          <View style={styles.groupCard}>
            <View style={styles.scanMarketsFoldRow}>
              <View style={styles.scanMarketsFoldTitle}>
                <SectionFoldHeader
                  title="IMPLIED ASK & CHEAP ENTRY"
                  expanded={sectionsOpen.impliedAsk}
                  onToggle={() => toggleSection("impliedAsk")}
                />
              </View>
              {sectionsOpen.impliedAsk && impliedAskSectionDirty && (
                <View style={styles.dirtyDot} />
              )}
            </View>
            {sectionsOpen.impliedAsk && (
              <>
                <Text style={styles.scanMarketsHint}>
                  Min/max entry implied ask and cheap-entry band tune
                  directional entries (per scope: global or asset prefix).
                </Text>
                {ENTRY_PRICE_KEYS.map((key) => {
                  const def = RISK_CONTROL_MAP.get(key);
                  if (!def) return null;
                  return (
                    <ControlRow
                      key={def.key}
                      def={def}
                      value={local[def.key]}
                      savedValue={savedValues[def.key]}
                      onChange={update(def.key)}
                      disabled={locked}
                    />
                  );
                })}
              </>
            )}
          </View>

          <View style={styles.groupCard}>
            <View style={styles.scanMarketsFoldRow}>
              <View style={styles.scanMarketsFoldTitle}>
                <SectionFoldHeader
                  title="POSITION SIZING"
                  expanded={sectionsOpen.positionSizing}
                  onToggle={() => toggleSection("positionSizing")}
                />
              </View>
              {sectionsOpen.positionSizing && positionSizingSectionDirty && (
                <View style={styles.dirtyDot} />
              )}
            </View>
            {sectionsOpen.positionSizing && (
              <>
                <Text style={styles.scanMarketsHint}>
                  Min edge still gates entries. Legacy mode scales contracts
                  from model edge above min; Trend+spread uses trend strength
                  and inverse combined spread (when Max Spread is 0, Spread ref
                  normalizes spread for sizing).
                </Text>
                <View style={styles.scopeRow}>
                  {(
                    [
                      { mode: "edge" as const, label: "Edge (legacy)" },
                      {
                        mode: "trend_spread" as const,
                        label: "Trend + spread",
                      },
                    ] as const
                  ).map(({ mode, label }) => {
                    const selected = local.positionSizingMode === mode;
                    return (
                      <HapticPressable
                        key={mode}
                        style={[
                          styles.scopeChip,
                          selected && styles.scopeChipSelected,
                          locked && { opacity: 0.45 },
                        ]}
                        onPress={() => {
                          if (locked) return;
                          setUserEdited(true);
                          setLocal((prev) => ({
                            ...prev,
                            positionSizingMode: mode,
                          }));
                        }}
                        disabled={locked}
                      >
                        <Text
                          style={[
                            styles.scopeChipLabel,
                            selected && styles.scopeChipLabelSelected,
                          ]}
                        >
                          {label}
                        </Text>
                      </HapticPressable>
                    );
                  })}
                </View>
                {POSITION_SIZING_SLIDER_KEYS.map((key) => {
                  const def = RISK_CONTROL_MAP.get(key);
                  if (!def) return null;
                  const trendSpread =
                    local.positionSizingMode === "trend_spread";
                  return (
                    <ControlRow
                      key={def.key}
                      def={def}
                      value={local[def.key]}
                      savedValue={savedValues[def.key]}
                      onChange={update(def.key)}
                      disabled={locked || !trendSpread}
                    />
                  );
                })}
              </>
            )}
          </View>

          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="HIGH-EDGE EARLY DEFER"
                    expanded={sectionsOpen.highEdgeDefer}
                    onToggle={() => toggleSection("highEdgeDefer")}
                  />
                </View>
                {sectionsOpen.highEdgeDefer && highEdgeDeferSectionDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.highEdgeDefer && (
                <>
                  <Text style={styles.scanMarketsHint}>
                    When enabled, a very high edge soon after open may skip one
                    scan if the book is wide, history is thin, or the
                    opening-snipe path applies—then retry next cycle.
                  </Text>
                  <View style={styles.sectionToggleRow}>
                    <View style={styles.sectionTitleWithBadge}>
                      <View style={styles.toggleTitleCol}>
                        <Text style={styles.sectionHeaderInline}>
                          Enable rule
                        </Text>
                        <Text style={styles.toggleRowSublabel}>
                          Master switch; thresholds are per slider below.
                        </Text>
                      </View>
                    </View>
                    <View style={styles.sectionToggleRight}>
                      {local.highEdgeDeferEnabled !==
                        savedValues.highEdgeDeferEnabled && (
                        <View style={styles.dirtyDot} />
                      )}
                      <HapticPressable
                        style={[
                          styles.toggleTrack,
                          styles.toggleTrackSmall,
                          local.highEdgeDeferEnabled && styles.toggleTrackOn,
                          locked && { opacity: 0.45 },
                        ]}
                        onPress={() => {
                          if (locked) return;
                          setUserEdited(true);
                          setLocal((prev) => ({
                            ...prev,
                            highEdgeDeferEnabled: !prev.highEdgeDeferEnabled,
                          }));
                        }}
                        disabled={locked}
                      >
                        <View
                          style={[
                            styles.toggleThumb,
                            styles.toggleThumbSmall,
                            local.highEdgeDeferEnabled &&
                              styles.toggleThumbSmallOn,
                          ]}
                        />
                      </HapticPressable>
                    </View>
                  </View>
                  {HIGH_EDGE_DEFER_CONTROLS.map((def) => (
                    <ControlRow
                      key={def.key}
                      def={def}
                      value={local[def.key]}
                      savedValue={savedValues[def.key]}
                      onChange={update(def.key)}
                      disabled={locked}
                    />
                  ))}
                </>
              )}
            </View>
          )}

          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="SCAN MARKETS"
                    expanded={sectionsOpen.scanMarkets}
                    onToggle={() => toggleSection("scanMarkets")}
                  />
                </View>
                {sectionsOpen.scanMarkets && scanMarketsDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.scanMarkets && (
                <Text style={styles.scanMarketsHint}>
                  Crypto series included when fetching open markets. Uncheck to
                  skip an asset entirely.
                </Text>
              )}
              {sectionsOpen.scanMarkets &&
                SCAN_MARKET_ROWS.map(({ prefix, label }, idx) => {
                  const on = local.cryptoEventPrefixes.includes(prefix);
                  const savedOn =
                    savedValues.cryptoEventPrefixes.includes(prefix);
                  return (
                    <View
                      key={prefix}
                      style={[
                        styles.scanMarketRow,
                        SCAN_MARKET_ROWS.length - 1 === idx && {
                          borderBottomWidth: 0,
                        },
                      ]}
                    >
                      <View style={styles.scanMarketLabelCol}>
                        <Text style={styles.scanMarketLabel}>{label}</Text>
                        <Text style={styles.scanMarketPrefix}>{prefix}</Text>
                      </View>
                      <View style={styles.sectionToggleRight}>
                        {on !== savedOn && <View style={styles.dirtyDot} />}
                        <HapticPressable
                          style={[
                            styles.toggleTrack,
                            styles.toggleTrackSmall,
                            on && styles.toggleTrackOn,
                            locked && { opacity: 0.45 },
                          ]}
                          onPress={() => {
                            if (locked) return;
                            setUserEdited(true);
                            setLocal((prev) => {
                              const next = new Set(prev.cryptoEventPrefixes);
                              if (next.has(prefix)) next.delete(prefix);
                              else next.add(prefix);
                              return {
                                ...prev,
                                cryptoEventPrefixes:
                                  normalizeCryptoPrefixes(next),
                              };
                            });
                          }}
                          disabled={locked}
                        >
                          <View
                            style={[
                              styles.toggleThumb,
                              styles.toggleThumbSmall,
                              on && styles.toggleThumbSmallOn,
                            ]}
                          />
                        </HapticPressable>
                      </View>
                    </View>
                  );
                })}
            </View>
          )}

          <View style={styles.groupCard}>
            <View style={styles.scanMarketsFoldRow}>
              <View style={styles.scanMarketsFoldTitle}>
                <SectionFoldHeader
                  title="POSITION RULES"
                  expanded={sectionsOpen.positionRules}
                  onToggle={() => toggleSection("positionRules")}
                />
              </View>
              {sectionsOpen.positionRules && positionRulesSectionDirty && (
                <View style={styles.dirtyDot} />
              )}
            </View>
            {sectionsOpen.positionRules && (
              <View style={styles.positionRulesNested}>
                {isGlobalScope && (
                  <View style={styles.groupCardNested}>
                    <SectionFoldHeader
                      nested
                      title="AI MODEL"
                      expanded={sectionsOpen.aiModel}
                      onToggle={() => toggleSection("aiModel")}
                    />
                    {sectionsOpen.aiModel && (
                      <>
                        <Text style={styles.scanMarketsHint}>
                          Global switch for AI decision gating. Predictions are
                          still captured for analytics when this is off.
                        </Text>
                        <View style={styles.sectionToggleRow}>
                          <View style={styles.sectionTitleWithBadge}>
                            <View style={styles.toggleTitleCol}>
                              <Text style={styles.sectionHeaderInline}>
                                Enable AI decision gate
                              </Text>
                              <Text style={styles.toggleRowSublabel}>
                                Global-only. Applies to all markets.
                              </Text>
                            </View>
                          </View>
                          <View style={styles.sectionToggleRight}>
                            {aiModelDirty && <View style={styles.dirtyDot} />}
                            <HapticPressable
                              style={[
                                styles.toggleTrack,
                                styles.toggleTrackSmall,
                                local.aiModelEnabled && styles.toggleTrackOn,
                                locked && { opacity: 0.45 },
                              ]}
                              onPress={() => {
                                if (locked) return;
                                setUserEdited(true);
                                setLocal((prev) => ({
                                  ...prev,
                                  aiModelEnabled: !prev.aiModelEnabled,
                                }));
                              }}
                              disabled={locked}
                            >
                              <View
                                style={[
                                  styles.toggleThumb,
                                  styles.toggleThumbSmall,
                                  local.aiModelEnabled &&
                                    styles.toggleThumbSmallOn,
                                ]}
                              />
                            </HapticPressable>
                          </View>
                        </View>
                        {(() => {
                          const lowerDef = RISK_CONTROL_MAP.get(
                            "aiModelConfidenceLowerBound",
                          );
                          const upperDef = RISK_CONTROL_MAP.get(
                            "aiModelConfidenceUpperBound",
                          );
                          if (!lowerDef || !upperDef) return null;
                          const thresholdDef = RISK_CONTROL_MAP.get(
                            "aiModelConfidenceThreshold",
                          );
                          const multDef = RISK_CONTROL_MAP.get(
                            "aiDecisionMultiplier",
                          );
                          if (!thresholdDef || !multDef) return null;
                          return (
                            <>
                              <ControlRow
                                def={thresholdDef}
                                value={local.aiModelConfidenceThreshold}
                                savedValue={
                                  savedValues.aiModelConfidenceThreshold
                                }
                                onChange={update(thresholdDef.key)}
                                disabled={locked}
                              />
                              <ControlRow
                                def={lowerDef}
                                value={local.aiModelConfidenceLowerBound}
                                savedValue={
                                  savedValues.aiModelConfidenceLowerBound
                                }
                                onChange={update(lowerDef.key)}
                                disabled={locked}
                              />
                              <ControlRow
                                def={upperDef}
                                value={local.aiModelConfidenceUpperBound}
                                savedValue={
                                  savedValues.aiModelConfidenceUpperBound
                                }
                                onChange={update(upperDef.key)}
                                disabled={locked}
                              />
                              <ControlRow
                                def={multDef}
                                value={local.aiDecisionMultiplier}
                                savedValue={savedValues.aiDecisionMultiplier}
                                onChange={update(multDef.key)}
                                disabled={locked}
                              />
                            </>
                          );
                        })()}
                      </>
                    )}
                  </View>
                )}

                {isGlobalScope && (
                  <View style={styles.groupCardNested}>
                    <SectionFoldHeader
                      nested
                      title="MAX OPEN POSITIONS"
                      expanded={sectionsOpen.positionLimits}
                      onToggle={() => toggleSection("positionLimits")}
                    />
                    {sectionsOpen.positionLimits && (
                      <>
                        <Text style={styles.scanMarketsHint}>
                          Global cap on concurrent open positions (across
                          markets).
                        </Text>
                        {POSITION_LIMIT_KEYS.map((key) => {
                          const def = RISK_CONTROL_MAP.get(key);
                          if (!def) return null;
                          return (
                            <ControlRow
                              key={def.key}
                              def={def}
                              value={local[def.key]}
                              savedValue={savedValues[def.key]}
                              onChange={update(def.key)}
                              disabled={locked}
                            />
                          );
                        })}
                      </>
                    )}
                  </View>
                )}

                {isGlobalScope && (
                  <View style={styles.groupCardNested}>
                    <SectionFoldHeader
                      nested
                      title="LOSS-STREAK AUTO-PAUSE"
                      expanded={sectionsOpen.lossStreak}
                      onToggle={() => toggleSection("lossStreak")}
                    />
                    {sectionsOpen.lossStreak && (
                      <>
                        <Text style={styles.scanMarketsHint}>
                          Pauses the bot when enough settled trades with negative
                          P&L occur within a rolling time window (same mode as
                          paper/live).
                        </Text>
                        <View style={styles.sectionToggleRow}>
                          <View style={styles.sectionTitleWithBadge}>
                            <View style={styles.toggleTitleCol}>
                              <Text style={styles.sectionHeaderInline}>
                                Enable loss-streak auto-pause
                              </Text>
                              <Text style={styles.toggleRowSublabel}>
                                Uses each trade&apos;s settled time; counts losses
                                in the last window minutes.
                              </Text>
                            </View>
                          </View>
                          <View style={styles.sectionToggleRight}>
                            {local.lossStreakPauseEnabled !==
                              savedValues.lossStreakPauseEnabled && (
                              <View style={styles.dirtyDot} />
                            )}
                            <HapticPressable
                              style={[
                                styles.toggleTrack,
                                styles.toggleTrackSmall,
                                local.lossStreakPauseEnabled &&
                                  styles.toggleTrackOn,
                                locked && { opacity: 0.45 },
                              ]}
                              onPress={() => {
                                if (locked) return;
                                setUserEdited(true);
                                setLocal((prev) => ({
                                  ...prev,
                                  lossStreakPauseEnabled:
                                    !prev.lossStreakPauseEnabled,
                                }));
                              }}
                              disabled={locked}
                            >
                              <View
                                style={[
                                  styles.toggleThumb,
                                  styles.toggleThumbSmall,
                                  local.lossStreakPauseEnabled &&
                                    styles.toggleThumbSmallOn,
                                ]}
                              />
                            </HapticPressable>
                          </View>
                        </View>
                        {(
                          [
                            "lossStreakMinLosses",
                            "lossStreakWindowMinutes",
                            "lossStreakMaxLossAmount",
                            "lossStreakAutoResumeAfterHours",
                          ] as const
                        ).map((key) => {
                          const def = RISK_CONTROL_MAP.get(key);
                          if (!def) return null;
                          return (
                            <ControlRow
                              key={def.key}
                              def={def}
                              value={local[def.key]}
                              savedValue={savedValues[def.key]}
                              onChange={update(def.key)}
                              disabled={
                                locked || !local.lossStreakPauseEnabled
                              }
                            />
                          );
                        })}
                      </>
                    )}
                  </View>
                )}

                <View style={styles.groupCardNested}>
                  <SectionFoldHeader
                    nested
                    title="TOP-UP"
                    expanded={sectionsOpen.topUp}
                    onToggle={() => toggleSection("topUp")}
                  />
                  {sectionsOpen.topUp && (
                    <>
                      <View style={styles.sectionToggleRow}>
                        <View style={styles.sectionTitleWithBadge}>
                          <View
                            style={[
                              styles.ruleStatusBadge,
                              local.topUpEnabled
                                ? styles.ruleStatusBadgeOn
                                : styles.ruleStatusBadgeOff,
                            ]}
                          >
                            <Text
                              style={[
                                styles.ruleStatusBadgeText,
                                local.topUpEnabled
                                  ? styles.ruleStatusBadgeTextOn
                                  : styles.ruleStatusBadgeTextOff,
                              ]}
                            >
                              {local.topUpEnabled ? "ENABLED" : "DISABLED"}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.sectionToggleRight}>
                          {topUpSectionDirty && <View style={styles.dirtyDot} />}
                          <HapticPressable
                            style={[
                              styles.toggleTrack,
                              styles.toggleTrackSmall,
                              local.topUpEnabled && styles.toggleTrackOn,
                              locked && { opacity: 0.45 },
                            ]}
                            onPress={() => {
                              if (locked) return;
                              setUserEdited(true);
                              setLocal((prev) => ({
                                ...prev,
                                topUpEnabled: !prev.topUpEnabled,
                              }));
                            }}
                            disabled={locked}
                          >
                            <View
                              style={[
                                styles.toggleThumb,
                                styles.toggleThumbSmall,
                                local.topUpEnabled && styles.toggleThumbSmallOn,
                              ]}
                            />
                          </HapticPressable>
                        </View>
                      </View>
                      {TOP_UP_CONTROLS.map((def) => (
                        <ControlRow
                          key={def.key}
                          def={def}
                          value={local[def.key]}
                          savedValue={savedValues[def.key]}
                          onChange={update(def.key)}
                          disabled={locked || !local.topUpEnabled}
                        />
                      ))}
                    </>
                  )}
                </View>

                {isGlobalScope && (
                  <View style={styles.groupCardNested}>
                    <SectionFoldHeader
                      nested
                      title="STOP-LOSS"
                      expanded={sectionsOpen.stopLoss}
                      onToggle={() => toggleSection("stopLoss")}
                    />
                    {sectionsOpen.stopLoss && (
                      <>
                        <View style={styles.sectionToggleRow}>
                          <View style={styles.sectionTitleWithBadge}>
                            <View
                              style={[
                                styles.ruleStatusBadge,
                                local.exitMonitorEnabled
                                  ? styles.ruleStatusBadgeOn
                                  : styles.ruleStatusBadgeOff,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.ruleStatusBadgeText,
                                  local.exitMonitorEnabled
                                    ? styles.ruleStatusBadgeTextOn
                                    : styles.ruleStatusBadgeTextOff,
                                ]}
                              >
                                {local.exitMonitorEnabled ? "ON" : "OFF"}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.sectionToggleRight}>
                            {stopLossSectionDirty && (
                              <View style={styles.dirtyDot} />
                            )}
                            <HapticPressable
                              style={[
                                styles.toggleTrack,
                                styles.toggleTrackSmall,
                                local.exitMonitorEnabled &&
                                  styles.toggleTrackOn,
                                locked && { opacity: 0.45 },
                              ]}
                              onPress={() => {
                                if (locked) return;
                                setUserEdited(true);
                                setLocal((prev) => ({
                                  ...prev,
                                  exitMonitorEnabled: !prev.exitMonitorEnabled,
                                }));
                              }}
                              disabled={locked}
                            >
                              <View
                                style={[
                                  styles.toggleThumb,
                                  styles.toggleThumbSmall,
                                  local.exitMonitorEnabled &&
                                    styles.toggleThumbSmallOn,
                                ]}
                              />
                            </HapticPressable>
                          </View>
                        </View>
                        {STOP_LOSS_CONTROLS.map((def) => (
                          <ControlRow
                            key={def.key}
                            def={def}
                            value={local[def.key]}
                            savedValue={savedValues[def.key]}
                            onChange={update(def.key)}
                            disabled={locked || !local.exitMonitorEnabled}
                          />
                        ))}
                      </>
                    )}
                  </View>
                )}

                {isGlobalScope && (
                  <View style={styles.groupCardNested}>
                    <SectionFoldHeader
                      nested
                      title="EARLY TAKE-PROFIT"
                      expanded={sectionsOpen.earlyTp}
                      onToggle={() => toggleSection("earlyTp")}
                    />
                    {sectionsOpen.earlyTp && (
                      <>
                        <View style={styles.sectionToggleRow}>
                          <View style={styles.sectionTitleWithBadge}>
                            <View
                              style={[
                                styles.ruleStatusBadge,
                                local.earlyTakeProfitEnabled
                                  ? styles.ruleStatusBadgeOn
                                  : styles.ruleStatusBadgeOff,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.ruleStatusBadgeText,
                                  local.earlyTakeProfitEnabled
                                    ? styles.ruleStatusBadgeTextOn
                                    : styles.ruleStatusBadgeTextOff,
                                ]}
                              >
                                {local.earlyTakeProfitEnabled
                                  ? "ENABLED"
                                  : "DISABLED"}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.sectionToggleRight}>
                            {local.earlyTakeProfitEnabled !==
                              savedValues.earlyTakeProfitEnabled && (
                              <View style={styles.dirtyDot} />
                            )}
                            <HapticPressable
                              style={[
                                styles.toggleTrack,
                                styles.toggleTrackSmall,
                                local.earlyTakeProfitEnabled &&
                                  styles.toggleTrackOn,
                                locked && { opacity: 0.45 },
                              ]}
                              onPress={() => {
                                if (locked) return;
                                setUserEdited(true);
                                setLocal((prev) => ({
                                  ...prev,
                                  earlyTakeProfitEnabled:
                                    !prev.earlyTakeProfitEnabled,
                                }));
                              }}
                              disabled={locked}
                            >
                              <View
                                style={[
                                  styles.toggleThumb,
                                  styles.toggleThumbSmall,
                                  local.earlyTakeProfitEnabled &&
                                    styles.toggleThumbSmallOn,
                                ]}
                              />
                            </HapticPressable>
                          </View>
                        </View>
                        {EARLY_TP_CONTROLS.map((def) => (
                          <ControlRow
                            key={def.key}
                            def={def}
                            value={local[def.key]}
                            savedValue={savedValues[def.key]}
                            onChange={update(def.key)}
                            disabled={
                              locked || !local.earlyTakeProfitEnabled
                            }
                          />
                        ))}
                      </>
                    )}
                  </View>
                )}

                {isGlobalScope && (
                  <View style={styles.groupCardNested}>
                    <SectionFoldHeader
                      nested
                      title="EARLY CUT-LOSS"
                      expanded={sectionsOpen.earlyCl}
                      onToggle={() => toggleSection("earlyCl")}
                    />
                    {sectionsOpen.earlyCl && (
                      <>
                        <View style={styles.sectionToggleRow}>
                          <View style={styles.sectionTitleWithBadge}>
                            <View
                              style={[
                                styles.ruleStatusBadge,
                                local.earlyCutLossEnabled
                                  ? styles.ruleStatusBadgeOn
                                  : styles.ruleStatusBadgeOff,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.ruleStatusBadgeText,
                                  local.earlyCutLossEnabled
                                    ? styles.ruleStatusBadgeTextOn
                                    : styles.ruleStatusBadgeTextOff,
                                ]}
                              >
                                {local.earlyCutLossEnabled
                                  ? "ENABLED"
                                  : "DISABLED"}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.sectionToggleRight}>
                            {local.earlyCutLossEnabled !==
                              savedValues.earlyCutLossEnabled && (
                              <View style={styles.dirtyDot} />
                            )}
                            <HapticPressable
                              style={[
                                styles.toggleTrack,
                                styles.toggleTrackSmall,
                                local.earlyCutLossEnabled &&
                                  styles.toggleTrackOn,
                                locked && { opacity: 0.45 },
                              ]}
                              onPress={() => {
                                if (locked) return;
                                setUserEdited(true);
                                setLocal((prev) => ({
                                  ...prev,
                                  earlyCutLossEnabled:
                                    !prev.earlyCutLossEnabled,
                                }));
                              }}
                              disabled={locked}
                            >
                              <View
                                style={[
                                  styles.toggleThumb,
                                  styles.toggleThumbSmall,
                                  local.earlyCutLossEnabled &&
                                    styles.toggleThumbSmallOn,
                                ]}
                              />
                            </HapticPressable>
                          </View>
                        </View>
                        {EARLY_CL_CONTROLS.map((def) => (
                          <ControlRow
                            key={def.key}
                            def={def}
                            value={local[def.key]}
                            savedValue={savedValues[def.key]}
                            onChange={update(def.key)}
                            disabled={locked || !local.earlyCutLossEnabled}
                          />
                        ))}
                      </>
                    )}
                  </View>
                )}
              </View>
            )}
          </View>

          {!locked && (
            <View style={styles.buttonRow}>
              <HapticPressable
                style={[
                  styles.button,
                  styles.revertButton,
                  !hasChanges && styles.buttonDisabled,
                ]}
                onPress={handleRevert}
                disabled={!hasChanges}
              >
                <Text
                  style={[
                    styles.buttonText,
                    !hasChanges && styles.buttonTextDisabled,
                  ]}
                >
                  Revert
                </Text>
              </HapticPressable>
              <HapticPressable
                style={[
                  styles.button,
                  styles.saveButton,
                  (!hasChanges || isLoading) && styles.buttonDisabled,
                ]}
                onPress={handleSave}
                disabled={!hasChanges || isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color={theme.textWhite} />
                ) : (
                  <Text
                    style={[
                      styles.buttonText,
                      styles.saveButtonText,
                      !hasChanges && styles.buttonTextDisabled,
                    ]}
                  >
                    Save
                  </Text>
                )}
              </HapticPressable>
            </View>
          )}
      </>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "transparent",
    padding: 0,
    borderRadius: 0,
    borderWidth: 0,
  },
  heroCard: {
    position: "relative",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: C_SURFACE_ELEVATED,
    marginBottom: 14,
    overflow: "hidden",
  },
  heroAccent: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: C_ACCENT_DIM,
    opacity: 0.95,
  },
  heroInner: {
    paddingLeft: 16,
    paddingRight: 12,
    paddingTop: 12,
    paddingBottom: 12,
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  heroIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: C_ACCENT_MUTED,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.accentBorderStrong,
  },
  heroTitleTextCol: {
    flex: 1,
    minWidth: 0,
  },
  heroKicker: {
    color: theme.textSlate500,
    fontSize: 9,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.4,
    marginBottom: 2,
  },
  heroTitle: {
    color: theme.controlLightSurface,
    fontSize: 17,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 0.5,
  },
  heroHint: {
    marginTop: 10,
    color: theme.textSlate400,
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 16,
  },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  titleRowMobile: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  titleActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  titleActionsMobile: {
    width: "100%",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  scopeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexWrap: "wrap",
    justifyContent: "flex-end",
  },
  scopeRowHeaderMobile: {
    flex: 1,
    justifyContent: "flex-start",
    rowGap: 4,
  },
  scopeRowMobileBelow: {
    marginTop: 8,
    width: "100%",
    justifyContent: "flex-end",
    rowGap: 4,
  },
  scopeChip: {
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: C_OVERLAY,
  },
  scopeChipSelected: {
    borderColor: C_ACCENT_DIM,
    backgroundColor: C_ACCENT_MUTED,
  },
  scopeChipLabel: {
    color: theme.textSlate400,
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  scopeChipLabelSelected: {
    color: C_ACCENT,
  },
  /** Title column in header row (non-collapsible main CONTROLS block). */
  dashboardTitleFold: {
    flex: 1,
    minWidth: 0,
    marginBottom: 0,
  },
  sectionHeader: {
    color: theme.textSubtle,
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
    marginTop: 12,
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  riskSubsectionHeader: {
    color: theme.textSubtle,
    fontSize: 9,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 8,
    marginBottom: 2,
    letterSpacing: 0.5,
  },
  groupCard: {
    borderWidth: 1,
    borderColor: C_BORDER,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 12,
    backgroundColor: C_SURFACE,
  },
  groupCardNested: {
    borderWidth: 1,
    borderColor: C_BORDER,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: C_SURFACE_ELEVATED,
  },
  positionRulesNested: {
    marginTop: 8,
    paddingLeft: 12,
    borderLeftWidth: 3,
    borderLeftColor: theme.accentBorderLeft,
    gap: 12,
  },
  scanMarketsFoldRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  scanMarketsFoldTitle: {
    flex: 1,
    minWidth: 0,
  },
  scanMarketsHint: {
    color: theme.textSlate500,
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 10,
    lineHeight: 15,
  },
  toggleTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  toggleRowSublabel: {
    color: theme.textSlate500,
    fontSize: 9,
    fontFamily: "monospace",
    marginTop: 4,
    lineHeight: 13,
  },
  scanMarketRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C_BORDER_STRONG,
  },
  scanMarketLabelCol: {
    flex: 1,
    marginRight: 8,
  },
  scanMarketLabel: {
    color: theme.textSecondary,
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  scanMarketPrefix: {
    color: theme.textSubtle,
    fontSize: 8,
    fontFamily: "monospace",
    marginTop: 1,
  },
  sectionFoldHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
    marginBottom: 0,
  },
  sectionFoldHeaderNested: {
    paddingVertical: 2,
    gap: 6,
  },
  sectionFoldHeaderExpanded: {},
  sectionFoldTitle: {
    color: theme.textSlate300,
    fontSize: 11,
    fontWeight: "800",
    fontFamily: "monospace",
    letterSpacing: 1,
  },
  sectionFoldTitleNested: {
    fontSize: 10,
    fontWeight: "700",
    color: theme.textSlate400,
  },
  sectionTitleWithBadge: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginRight: 8,
  },
  sectionHeaderInline: {
    color: theme.textSlate300,
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.4,
  },
  ruleStatusBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 3,
  },
  ruleStatusBadgeOn: {
    backgroundColor: theme.successEmphasisBg,
  },
  ruleStatusBadgeOff: {
    backgroundColor: C_TRACK,
  },
  ruleStatusBadgeText: {
    fontSize: 7,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.3,
  },
  ruleStatusBadgeTextOn: {
    color: theme.successEmphasisText,
  },
  ruleStatusBadgeTextOff: {
    color: theme.textMuted,
  },
  lockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
    backgroundColor: theme.overlayHeavy,
  },
  lockBtnMobile: {
    marginLeft: "auto",
    alignSelf: "center",
  },
  lockBtnUnlocked: {
    borderColor: theme.warning,
    backgroundColor: theme.warningMutedBg,
  },
  lockLabel: {
    color: theme.textSlate400,
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  lockLabelUnlocked: {
    color: theme.warning,
  },
  controlRow: {
    paddingVertical: 10,
    marginBottom: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C_BORDER,
  },
  controlHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  controlLabel: {
    color: theme.textSecondary,
    fontSize: 12,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  controlTitleWrap: {
    flex: 1,
    paddingRight: 8,
  },
  controlSubLabel: {
    marginTop: 2,
    color: theme.textSlate400,
    fontSize: 10,
    lineHeight: 14,
  },
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.warning,
    marginLeft: 6,
  },
  controlBody: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  sliderContainer: {
    flex: 1,
  },
  controlValueBox: {
    flex: 1,
    width: 72,
    alignItems: "flex-end",
  },
  controlValue: {
    color: theme.controlLightSurface,
    fontSize: 14,
    fontFamily: "monospace",
    fontWeight: "700",
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: C_SURFACE_ELEVATED,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C_BORDER,
    textAlign: "right",
    overflow: "hidden",
  },
  controlValueDirty: {
    color: theme.warningBright,
  },
  controlValueInput: {
    color: theme.warningBright,
    fontSize: 14,
    fontFamily: "monospace",
    fontWeight: "700",
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: C_SURFACE_ELEVATED,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C_ACCENT_DIM,
    textAlign: "right",
    width: 72,
  },
  rangeLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 2,
  },
  rangeLabel: {
    color: theme.textSubtle,
    fontSize: 9,
    fontFamily: "monospace",
  },
  sliderTrackOuter: {
    height: 28,
    justifyContent: "center",
  },
  sliderTrackBg: {
    width: "100%",
    height: 7,
    backgroundColor: theme.controlPad,
    borderRadius: 4,
    overflow: "hidden",
  },
  sliderTrackFill: {
    height: "100%",
    backgroundColor: C_ACCENT_DIM,
    borderRadius: 4,
  },
  sliderThumb: {
    position: "absolute",
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.controlLightSurfaceAlt,
    borderWidth: 2,
    borderColor: C_ACCENT_DIM,
    marginLeft: -9,
    top: 5,
  },
  buttonRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C_BORDER_STRONG,
  },
  button: {
    paddingVertical: 11,
    paddingHorizontal: 22,
    borderRadius: 10,
    minWidth: 96,
    alignItems: "center",
  },
  revertButton: {
    backgroundColor: theme.controlDarkInset,
    borderWidth: 1,
    borderColor: C_BORDER_STRONG,
  },
  saveButton: {
    backgroundColor: theme.successDark,
    borderWidth: 1,
    borderColor: theme.successBorderMuted,
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  buttonText: {
    color: theme.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  saveButtonText: {
    color: theme.textWhite,
  },
  buttonTextDisabled: {
    color: theme.textMuted,
  },
  toggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  toggleTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: C_TRACK,
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  toggleTrackOn: {
    backgroundColor: theme.success,
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.textMuted,
  },
  toggleThumbOn: {
    alignSelf: "flex-end",
    backgroundColor: theme.textWhite,
  },
  toggleTrackSmall: {
    width: 34,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 2,
  },
  toggleThumbSmall: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  toggleThumbSmallOn: {
    alignSelf: "flex-end",
    backgroundColor: theme.textWhite,
  },
  sectionToggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 0,
    marginBottom: 4,
  },
  sectionToggleRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
});
