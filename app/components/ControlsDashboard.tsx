import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  PanResponder,
  LayoutChangeEvent,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { useSendCommandMutation } from "../store/commandsApi";
import {
  SCAN_MARKET_ROWS,
  DEFAULT_CRYPTO_EVENT_PREFIXES,
  normalizeCryptoPrefixes,
  cryptoPrefixesEqual,
} from "../lib/scanMarkets";

interface ControlDef {
  key:
    | "maxPositionSize"
    | "maxOpenPositions"
    | "dailyLossLimit"
    | "totalCapitalLimit"
    | "minCloseHours"
    | "shortTermMaxCloseHours"
    | "shortTermMinCloseMinutes"
    | "minMinutesAfterOpen"
    | "minMinutesBeforeClose"
    | "maxMinutesToClose"
    | "minStrikeDistancePct"
    | "autoStrikeDistanceAtrMultiple"
    | "maxSpread"
    | "maxDirectionalSpread"
    | "minDisplacement"
    | "minTrendStrength"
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
    | "lossStreakAutoResumeAfterHours";
  label: string;
  sublabel?: string;
  min: number;
  max: number;
  step: number;
  prefix: string;
  suffix?: string;
  decimals?: number;
}

const MAX_LOSS_STREAK_AUTO_RESUME_HOURS = 12;

function clampLossStreakAutoResumeHours(n: number | undefined): number {
  return Math.min(
    MAX_LOSS_STREAK_AUTO_RESUME_HOURS,
    Math.max(0, n ?? 0),
  );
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
    key: "minCloseHours",
    label: "Min Close Hours",
    min: 1,
    max: 48,
    step: 1,
    prefix: "",
    suffix: " h",
  },
  {
    key: "shortTermMaxCloseHours",
    label: "Short-Term Max Close",
    min: 1,
    max: 24,
    step: 1,
    prefix: "",
    suffix: " h",
  },
  {
    key: "shortTermMinCloseMinutes",
    label: "Short-Term Min Close",
    min: 1,
    max: 60,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "minMinutesAfterOpen",
    label: "Min Minutes After Open",
    min: 0,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "minMinutesBeforeClose",
    label: "Min Minutes Before Close",
    min: 0,
    max: 30,
    step: 1,
    prefix: "",
    suffix: " min",
  },
  {
    key: "maxMinutesToClose",
    label: "Max Minutes To Close",
    min: 1,
    max: 120,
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

function normalizeEntryHoursEt(hours: number[] | undefined): number[] {
  if (!hours) return [];
  return [...new Set(hours)]
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    .sort((a, b) => a - b);
}

function entryHoursEqual(
  a: number[] | undefined,
  b: number[] | undefined,
): boolean {
  const na = normalizeEntryHoursEt(a);
  const nb = normalizeEntryHoursEt(b);
  if (na.length !== nb.length) return false;
  return na.every((v, i) => v === nb[i]);
}

function formatEtHourLabel(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const ampm = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `ET ${hour12} ${ampm}`;
}

const CASH_LIMIT_KEYS = [
  "maxPositionSize",
  "dailyLossLimit",
  "totalCapitalLimit",
] as const;
const POSITION_LIMIT_KEYS = ["maxOpenPositions"] as const;
const TIME_WINDOW_KEYS = [
  "minCloseHours",
  "shortTermMaxCloseHours",
  "shortTermMinCloseMinutes",
  "minMinutesAfterOpen",
  "minMinutesBeforeClose",
  "maxMinutesToClose",
] as const;
const ENTRY_GUARD_KEYS = [
  "minStrikeDistancePct",
  "autoStrikeDistanceAtrMultiple",
  "maxSpread",
  "maxDirectionalSpread",
  "minDisplacement",
  "minTrendStrength",
] as const;

const ENTRY_PRICE_KEYS = [
  "minEntryImpliedAsk",
  "maxEntryImpliedAsk",
  "cheapEntryMaxImpliedAsk",
  "cheapEntryMinEdgeMultiplier",
  "cheapEntryMinTrendStrengthMultiplier",
] as const;

const POSITION_SIZING_SLIDER_KEYS = [
  "positionSizingTrendWeight",
  "positionSizingSpreadRef",
] as const;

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

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function snapToStep(v: number, step: number, min: number): number {
  return Math.round((v - min) / step) * step + min;
}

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
            backgroundColor: "#374151",
            borderRadius: 3,
            position: "relative",
          }}
        >
          <div
            style={{
              width: `${fraction * 100}%`,
              height: "100%",
              backgroundColor: "#3b82f6",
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
              backgroundColor: "#e5e7eb",
              borderStyle: "solid",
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
            <Pressable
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
            </Pressable>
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

type SectionKey =
  | "cashLimits"
  | "lossStreak"
  | "positionLimits"
  | "timeWindows"
  | "disabledHours"
  | "entryGuards"
  | "impliedAsk"
  | "positionSizing"
  | "highEdgeDefer"
  | "scanMarkets"
  | "topUp"
  | "stopLoss"
  | "earlyTp"
  | "earlyCl";

type DashboardScope =
  | "global"
  | "KXBTC"
  | "KXETH"
  | "KXSOL"
  | "KXXRP"
  | "KXDOGE"
  | "KXBNB"
  | "KXHYPE";

const DASHBOARD_SCOPE_OPTIONS: Array<{ scope: DashboardScope; label: string }> =
  [
    { scope: "global", label: "GLOBAL" },
    { scope: "KXBTC", label: "BTC" },
    { scope: "KXETH", label: "ETH" },
    { scope: "KXSOL", label: "SOL" },
    { scope: "KXXRP", label: "XRP" },
    { scope: "KXDOGE", label: "DOGE" },
    { scope: "KXBNB", label: "BNB" },
    { scope: "KXHYPE", label: "HYPE" },
  ];

function SectionFoldHeader({
  title,
  expanded,
  onToggle,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      style={[
        styles.sectionFoldHeader,
        expanded && styles.sectionFoldHeaderExpanded,
      ]}
      onPress={onToggle}
    >
      <Ionicons
        name={expanded ? "chevron-down" : "chevron-forward"}
        size={14}
        color="#9ca3af"
      />
      <Text style={styles.sectionFoldTitle}>{title}</Text>
    </Pressable>
  );
}

export default function ControlsDashboard() {
  const { width: viewportWidth } = useWindowDimensions();
  const useMobileHeaderLayout = viewportWidth <= 430;
  const cfg = useSelector((s: RootState) => s.bot.config);
  const [sendCommand, { isLoading }] = useSendCommandMutation();
  const [editingScope, setEditingScope] = useState<DashboardScope>("global");

  const [locked, setLocked] = useState(true);
  const [collapsed, setCollapsed] = useState(true);
  const [sectionsOpen, setSectionsOpen] = useState<Record<SectionKey, boolean>>(
    {
      cashLimits: false,
      lossStreak: false,
      positionLimits: false,
      timeWindows: false,
      disabledHours: false,
      entryGuards: false,
      impliedAsk: false,
      positionSizing: false,
      highEdgeDefer: false,
      scanMarkets: false,
      topUp: false,
      stopLoss: false,
      earlyTp: false,
      earlyCl: false,
    },
  );
  const toggleSection = (key: SectionKey) => {
    setSectionsOpen((s) => ({ ...s, [key]: !s[key] }));
  };
  const [local, setLocal] = useState({
    maxPositionSize: 50,
    maxOpenPositions: 5,
    dailyLossLimit: 500,
    totalCapitalLimit: 250,
    minCloseHours: 24,
    shortTermMaxCloseHours: 12,
    shortTermMinCloseMinutes: 5,
    minMinutesAfterOpen: 0,
    minMinutesBeforeClose: 2,
    maxMinutesToClose: 15,
    disabledEntryHoursEt: [] as number[],
    entryHoursStrictModeEnabled: false,
    entryHoursStrictMinStrikeDistancePct: 0.5,
    minStrikeDistancePct: 0.15,
    autoStrikeDistance: false,
    autoStrikeDistanceAtrMultiple: 1,
    maxSpread: 0.06,
    maxDirectionalSpread: 0,
    minDisplacement: 0.005,
    minTrendStrength: 0.6,
    topUpEnabled: false,
    topUpCooldownSec: 60,
    topUpMinCyclesSinceOpen: 5,
    topUpMinMinutesSinceFirstOpen: 5,
    topUpMaxMinutesToClose: 8,
    topUpMaxCount: 1,
    topUpEdgeMultiplier: 1.5,
    topUpTrendMultiplier: 1.3,
    topUpMinSpotVsStrikePct: 0.2,
    earlyTakeProfitEnabled: false,
    earlyTakeProfitPrice: 0.95,
    earlyTakeProfitMinMinutesLeft: 8,
    earlyTakeProfitMaxSpotDistancePct: 0.03,
    earlyCutLossEnabled: false,
    earlyCutLossPrice: 0.05,
    earlyCutLossMinMinutesLeft: 8,
    exitMonitorEnabled: true,
    stopLossPct: 18,
    stopLossSpotProximityPct: 0.5,
    cryptoEventPrefixes: [...DEFAULT_CRYPTO_EVENT_PREFIXES],
    highEdgeDeferEnabled: true,
    highEdgeDeferMinEdgePct: 20,
    highEdgeDeferMaxMarketAgeMinutes: 3,
    highEdgeDeferMinSpread: 0.04,
    highEdgeDeferThinHistoryExtraSnapshots: 0,
    positionSizingMode: "edge" as "edge" | "trend_spread",
    positionSizingTrendWeight: 0.5,
    positionSizingSpreadRef: 0.15,
    lossStreakPauseEnabled: false,
    lossStreakMinLosses: 3,
    lossStreakWindowMinutes: 60,
    lossStreakMaxLossAmount: 50,
    lossStreakAutoResumeAfterHours: 0,
    minEntryImpliedAsk: 0.55,
    maxEntryImpliedAsk: 0.88,
    cheapEntryMaxImpliedAsk: 0.65,
    cheapEntryMinEdgeMultiplier: 1.5,
    cheapEntryMinTrendStrengthMultiplier: 1.2,
  });

  const [userEdited, setUserEdited] = useState(false);

  const scopedCfg = useMemo(
    () =>
      cfg
        ? editingScope === "global"
          ? cfg
          : ({
              ...cfg,
              ...(cfg.perMarketOverrides?.[editingScope] ?? {}),
            } as typeof cfg)
        : null,
    [cfg, editingScope],
  );

  useEffect(() => {
    if (scopedCfg && !userEdited) {
      setLocal({
        maxPositionSize: scopedCfg.maxPositionSize,
        maxOpenPositions: scopedCfg.maxOpenPositions,
        dailyLossLimit: scopedCfg.dailyLossLimit,
        totalCapitalLimit: scopedCfg.totalCapitalLimit,
        minCloseHours: scopedCfg.minCloseHours ?? 24,
        shortTermMaxCloseHours: scopedCfg.shortTermMaxCloseHours ?? 12,
        shortTermMinCloseMinutes: scopedCfg.shortTermMinCloseMinutes ?? 5,
        minMinutesAfterOpen: scopedCfg.minMinutesAfterOpen ?? 0,
        minMinutesBeforeClose: scopedCfg.minMinutesBeforeClose ?? 2,
        maxMinutesToClose: scopedCfg.maxMinutesToClose ?? 15,
        disabledEntryHoursEt: normalizeEntryHoursEt(
          scopedCfg.disabledEntryHoursEt,
        ),
        entryHoursStrictModeEnabled:
          scopedCfg.entryHoursStrictModeEnabled ?? false,
        entryHoursStrictMinStrikeDistancePct:
          scopedCfg.entryHoursStrictMinStrikeDistancePct ?? 0.5,
        minStrikeDistancePct: scopedCfg.minStrikeDistancePct ?? 0.15,
        autoStrikeDistance: scopedCfg.autoStrikeDistance ?? false,
        autoStrikeDistanceAtrMultiple:
          scopedCfg.autoStrikeDistanceAtrMultiple ?? 1,
        maxSpread: scopedCfg.maxSpread ?? 0.06,
        maxDirectionalSpread: scopedCfg.maxDirectionalSpread ?? 0,
        minDisplacement: scopedCfg.minDisplacement ?? 0.005,
        minTrendStrength: scopedCfg.minTrendStrength ?? 0.6,
        topUpEnabled: scopedCfg.topUpEnabled ?? false,
        topUpCooldownSec: scopedCfg.topUpCooldownSec ?? 60,
        topUpMinCyclesSinceOpen: scopedCfg.topUpMinCyclesSinceOpen ?? 5,
        topUpMinMinutesSinceFirstOpen:
          scopedCfg.topUpMinMinutesSinceFirstOpen ?? 5,
        topUpMaxMinutesToClose: scopedCfg.topUpMaxMinutesToClose ?? 8,
        topUpMaxCount: scopedCfg.topUpMaxCount ?? 1,
        topUpEdgeMultiplier: scopedCfg.topUpEdgeMultiplier ?? 1.5,
        topUpTrendMultiplier: scopedCfg.topUpTrendMultiplier ?? 1.3,
        topUpMinSpotVsStrikePct: scopedCfg.topUpMinSpotVsStrikePct ?? 0.2,
        earlyTakeProfitEnabled: scopedCfg.earlyTakeProfitEnabled ?? false,
        earlyTakeProfitPrice: scopedCfg.earlyTakeProfitPrice ?? 0.95,
        earlyTakeProfitMinMinutesLeft:
          scopedCfg.earlyTakeProfitMinMinutesLeft ?? 8,
        earlyTakeProfitMaxSpotDistancePct:
          scopedCfg.earlyTakeProfitMaxSpotDistancePct ?? 0.03,
        earlyCutLossEnabled: scopedCfg.earlyCutLossEnabled ?? false,
        earlyCutLossPrice: scopedCfg.earlyCutLossPrice ?? 0.05,
        earlyCutLossMinMinutesLeft: scopedCfg.earlyCutLossMinMinutesLeft ?? 8,
        exitMonitorEnabled: scopedCfg.exitMonitorEnabled ?? true,
        stopLossPct: scopedCfg.stopLossPct ?? 18,
        stopLossSpotProximityPct: scopedCfg.stopLossSpotProximityPct ?? 0.5,
        cryptoEventPrefixes: normalizeCryptoPrefixes(
          scopedCfg.cryptoEventPrefixes?.length
            ? scopedCfg.cryptoEventPrefixes
            : DEFAULT_CRYPTO_EVENT_PREFIXES,
        ),
        highEdgeDeferEnabled: scopedCfg.highEdgeDeferEnabled ?? true,
        highEdgeDeferMinEdgePct: scopedCfg.highEdgeDeferMinEdgePct ?? 20,
        highEdgeDeferMaxMarketAgeMinutes:
          scopedCfg.highEdgeDeferMaxMarketAgeMinutes ?? 3,
        highEdgeDeferMinSpread: scopedCfg.highEdgeDeferMinSpread ?? 0.04,
        highEdgeDeferThinHistoryExtraSnapshots:
          scopedCfg.highEdgeDeferThinHistoryExtraSnapshots ?? 0,
        positionSizingMode: scopedCfg.positionSizingMode ?? "edge",
        positionSizingTrendWeight: scopedCfg.positionSizingTrendWeight ?? 0.5,
        positionSizingSpreadRef: scopedCfg.positionSizingSpreadRef ?? 0.15,
        lossStreakPauseEnabled: scopedCfg.lossStreakPauseEnabled ?? false,
        lossStreakMinLosses: scopedCfg.lossStreakMinLosses ?? 3,
        lossStreakWindowMinutes: scopedCfg.lossStreakWindowMinutes ?? 60,
        lossStreakMaxLossAmount: scopedCfg.lossStreakMaxLossAmount ?? 50,
        lossStreakAutoResumeAfterHours: clampLossStreakAutoResumeHours(
          scopedCfg.lossStreakAutoResumeAfterHours,
        ),
        minEntryImpliedAsk: scopedCfg.minEntryImpliedAsk ?? 0.55,
        maxEntryImpliedAsk: scopedCfg.maxEntryImpliedAsk ?? 0.88,
        cheapEntryMaxImpliedAsk: scopedCfg.cheapEntryMaxImpliedAsk ?? 0.65,
        cheapEntryMinEdgeMultiplier:
          scopedCfg.cheapEntryMinEdgeMultiplier ?? 1.5,
        cheapEntryMinTrendStrengthMultiplier:
          scopedCfg.cheapEntryMinTrendStrengthMultiplier ?? 1.2,
      });
    }
  }, [scopedCfg, userEdited]);

  const savedValues = scopedCfg
    ? {
        maxPositionSize: scopedCfg.maxPositionSize,
        maxOpenPositions: scopedCfg.maxOpenPositions,
        dailyLossLimit: scopedCfg.dailyLossLimit,
        totalCapitalLimit: scopedCfg.totalCapitalLimit,
        minCloseHours: scopedCfg.minCloseHours ?? 24,
        shortTermMaxCloseHours: scopedCfg.shortTermMaxCloseHours ?? 12,
        shortTermMinCloseMinutes: scopedCfg.shortTermMinCloseMinutes ?? 5,
        minMinutesAfterOpen: scopedCfg.minMinutesAfterOpen ?? 0,
        minMinutesBeforeClose: scopedCfg.minMinutesBeforeClose ?? 2,
        maxMinutesToClose: scopedCfg.maxMinutesToClose ?? 15,
        disabledEntryHoursEt: normalizeEntryHoursEt(
          scopedCfg.disabledEntryHoursEt,
        ),
        entryHoursStrictModeEnabled:
          scopedCfg.entryHoursStrictModeEnabled ?? false,
        entryHoursStrictMinStrikeDistancePct:
          scopedCfg.entryHoursStrictMinStrikeDistancePct ?? 0.5,
        minStrikeDistancePct: scopedCfg.minStrikeDistancePct ?? 0.15,
        autoStrikeDistance: scopedCfg.autoStrikeDistance ?? false,
        autoStrikeDistanceAtrMultiple:
          scopedCfg.autoStrikeDistanceAtrMultiple ?? 1,
        maxSpread: scopedCfg.maxSpread ?? 0.06,
        maxDirectionalSpread: scopedCfg.maxDirectionalSpread ?? 0,
        minDisplacement: scopedCfg.minDisplacement ?? 0.005,
        minTrendStrength: scopedCfg.minTrendStrength ?? 0.6,
        topUpEnabled: scopedCfg.topUpEnabled ?? false,
        topUpCooldownSec: scopedCfg.topUpCooldownSec ?? 60,
        topUpMinCyclesSinceOpen: scopedCfg.topUpMinCyclesSinceOpen ?? 5,
        topUpMinMinutesSinceFirstOpen:
          scopedCfg.topUpMinMinutesSinceFirstOpen ?? 5,
        topUpMaxMinutesToClose: scopedCfg.topUpMaxMinutesToClose ?? 8,
        topUpMaxCount: scopedCfg.topUpMaxCount ?? 1,
        topUpEdgeMultiplier: scopedCfg.topUpEdgeMultiplier ?? 1.5,
        topUpTrendMultiplier: scopedCfg.topUpTrendMultiplier ?? 1.3,
        topUpMinSpotVsStrikePct: scopedCfg.topUpMinSpotVsStrikePct ?? 0.2,
        earlyTakeProfitEnabled: scopedCfg.earlyTakeProfitEnabled ?? false,
        earlyTakeProfitPrice: scopedCfg.earlyTakeProfitPrice ?? 0.95,
        earlyTakeProfitMinMinutesLeft:
          scopedCfg.earlyTakeProfitMinMinutesLeft ?? 8,
        earlyTakeProfitMaxSpotDistancePct:
          scopedCfg.earlyTakeProfitMaxSpotDistancePct ?? 0.03,
        earlyCutLossEnabled: scopedCfg.earlyCutLossEnabled ?? false,
        earlyCutLossPrice: scopedCfg.earlyCutLossPrice ?? 0.05,
        earlyCutLossMinMinutesLeft: scopedCfg.earlyCutLossMinMinutesLeft ?? 8,
        exitMonitorEnabled: scopedCfg.exitMonitorEnabled ?? true,
        stopLossPct: scopedCfg.stopLossPct ?? 18,
        stopLossSpotProximityPct: scopedCfg.stopLossSpotProximityPct ?? 0.5,
        cryptoEventPrefixes: normalizeCryptoPrefixes(
          scopedCfg.cryptoEventPrefixes?.length
            ? scopedCfg.cryptoEventPrefixes
            : DEFAULT_CRYPTO_EVENT_PREFIXES,
        ),
        highEdgeDeferEnabled: scopedCfg.highEdgeDeferEnabled ?? true,
        highEdgeDeferMinEdgePct: scopedCfg.highEdgeDeferMinEdgePct ?? 20,
        highEdgeDeferMaxMarketAgeMinutes:
          scopedCfg.highEdgeDeferMaxMarketAgeMinutes ?? 3,
        highEdgeDeferMinSpread: scopedCfg.highEdgeDeferMinSpread ?? 0.04,
        highEdgeDeferThinHistoryExtraSnapshots:
          scopedCfg.highEdgeDeferThinHistoryExtraSnapshots ?? 0,
        positionSizingMode: scopedCfg.positionSizingMode ?? "edge",
        positionSizingTrendWeight: scopedCfg.positionSizingTrendWeight ?? 0.5,
        positionSizingSpreadRef: scopedCfg.positionSizingSpreadRef ?? 0.15,
        lossStreakPauseEnabled: scopedCfg.lossStreakPauseEnabled ?? false,
        lossStreakMinLosses: scopedCfg.lossStreakMinLosses ?? 3,
        lossStreakWindowMinutes: scopedCfg.lossStreakWindowMinutes ?? 60,
        lossStreakMaxLossAmount: scopedCfg.lossStreakMaxLossAmount ?? 50,
        lossStreakAutoResumeAfterHours: clampLossStreakAutoResumeHours(
          scopedCfg.lossStreakAutoResumeAfterHours,
        ),
        minEntryImpliedAsk: scopedCfg.minEntryImpliedAsk ?? 0.55,
        maxEntryImpliedAsk: scopedCfg.maxEntryImpliedAsk ?? 0.88,
        cheapEntryMaxImpliedAsk: scopedCfg.cheapEntryMaxImpliedAsk ?? 0.65,
        cheapEntryMinEdgeMultiplier:
          scopedCfg.cheapEntryMinEdgeMultiplier ?? 1.5,
        cheapEntryMinTrendStrengthMultiplier:
          scopedCfg.cheapEntryMinTrendStrengthMultiplier ?? 1.2,
      }
    : local;

  const isGlobalScope = editingScope === "global";
  const cashLimitsDirty = CASH_LIMIT_KEYS.some(
    (k) =>
      (isGlobalScope || k !== "totalCapitalLimit") &&
      local[k] !== savedValues[k],
  );
  const positionLimitsDirty = POSITION_LIMIT_KEYS.some(
    (k) => local[k] !== savedValues[k],
  );
  const timeWindowsDirty = TIME_WINDOW_KEYS.some(
    (k) => local[k] !== savedValues[k],
  );
  const disabledHoursDirty = !entryHoursEqual(
    local.disabledEntryHoursEt,
    savedValues.disabledEntryHoursEt,
  );
  const strictHoursConfigDirty =
    local.entryHoursStrictModeEnabled !==
      savedValues.entryHoursStrictModeEnabled ||
    local.entryHoursStrictMinStrikeDistancePct !==
      savedValues.entryHoursStrictMinStrikeDistancePct;
  const impliedAskSectionDirty = ENTRY_PRICE_KEYS.some(
    (k) => local[k] !== savedValues[k],
  );
  const entryGuardsDirty =
    ENTRY_GUARD_KEYS.some((k) => local[k] !== savedValues[k]) ||
    local.autoStrikeDistance !== savedValues.autoStrikeDistance;

  const highEdgeDeferSectionDirty =
    local.highEdgeDeferEnabled !== savedValues.highEdgeDeferEnabled ||
    HIGH_EDGE_DEFER_CONTROLS.some(
      (def) => local[def.key] !== savedValues[def.key],
    );

  const positionSizingSectionDirty =
    local.positionSizingMode !== savedValues.positionSizingMode ||
    POSITION_SIZING_SLIDER_KEYS.some((k) => local[k] !== savedValues[k]);

  const topUpSectionDirty =
    local.topUpEnabled !== savedValues.topUpEnabled ||
    TOP_UP_CONTROLS.some((def) => local[def.key] !== savedValues[def.key]);

  const scanMarketsDirty = !cryptoPrefixesEqual(
    local.cryptoEventPrefixes,
    savedValues.cryptoEventPrefixes,
  );

  const lossStreakDirty =
    isGlobalScope &&
    (local.lossStreakPauseEnabled !== savedValues.lossStreakPauseEnabled ||
      local.lossStreakMinLosses !== savedValues.lossStreakMinLosses ||
      local.lossStreakWindowMinutes !== savedValues.lossStreakWindowMinutes ||
      local.lossStreakMaxLossAmount !== savedValues.lossStreakMaxLossAmount ||
      local.lossStreakAutoResumeAfterHours !==
        savedValues.lossStreakAutoResumeAfterHours);

  const hasChanges =
    local.maxPositionSize !== savedValues.maxPositionSize ||
    (isGlobalScope &&
      local.maxOpenPositions !== savedValues.maxOpenPositions) ||
    local.dailyLossLimit !== savedValues.dailyLossLimit ||
    (isGlobalScope &&
      local.totalCapitalLimit !== savedValues.totalCapitalLimit) ||
    (isGlobalScope &&
      (local.minCloseHours !== savedValues.minCloseHours ||
        local.shortTermMaxCloseHours !== savedValues.shortTermMaxCloseHours ||
        local.shortTermMinCloseMinutes !==
          savedValues.shortTermMinCloseMinutes ||
        local.minMinutesAfterOpen !== savedValues.minMinutesAfterOpen ||
        local.minMinutesBeforeClose !== savedValues.minMinutesBeforeClose ||
        local.maxMinutesToClose !== savedValues.maxMinutesToClose ||
        local.entryHoursStrictModeEnabled !==
          savedValues.entryHoursStrictModeEnabled ||
        local.entryHoursStrictMinStrikeDistancePct !==
          savedValues.entryHoursStrictMinStrikeDistancePct ||
        !entryHoursEqual(
          local.disabledEntryHoursEt,
          savedValues.disabledEntryHoursEt,
        ))) ||
    local.minStrikeDistancePct !== savedValues.minStrikeDistancePct ||
    local.autoStrikeDistance !== savedValues.autoStrikeDistance ||
    local.autoStrikeDistanceAtrMultiple !==
      savedValues.autoStrikeDistanceAtrMultiple ||
    local.maxSpread !== savedValues.maxSpread ||
    local.maxDirectionalSpread !== savedValues.maxDirectionalSpread ||
    local.minDisplacement !== savedValues.minDisplacement ||
    local.minTrendStrength !== savedValues.minTrendStrength ||
    local.minEntryImpliedAsk !== savedValues.minEntryImpliedAsk ||
    local.maxEntryImpliedAsk !== savedValues.maxEntryImpliedAsk ||
    local.cheapEntryMaxImpliedAsk !== savedValues.cheapEntryMaxImpliedAsk ||
    local.cheapEntryMinEdgeMultiplier !==
      savedValues.cheapEntryMinEdgeMultiplier ||
    local.cheapEntryMinTrendStrengthMultiplier !==
      savedValues.cheapEntryMinTrendStrengthMultiplier ||
    positionSizingSectionDirty ||
    highEdgeDeferSectionDirty ||
    topUpSectionDirty ||
    local.earlyTakeProfitEnabled !== savedValues.earlyTakeProfitEnabled ||
    local.earlyTakeProfitPrice !== savedValues.earlyTakeProfitPrice ||
    local.earlyTakeProfitMinMinutesLeft !==
      savedValues.earlyTakeProfitMinMinutesLeft ||
    local.earlyTakeProfitMaxSpotDistancePct !==
      savedValues.earlyTakeProfitMaxSpotDistancePct ||
    local.earlyCutLossEnabled !== savedValues.earlyCutLossEnabled ||
    local.earlyCutLossPrice !== savedValues.earlyCutLossPrice ||
    local.earlyCutLossMinMinutesLeft !==
      savedValues.earlyCutLossMinMinutesLeft ||
    local.exitMonitorEnabled !== savedValues.exitMonitorEnabled ||
    local.stopLossPct !== savedValues.stopLossPct ||
    local.stopLossSpotProximityPct !== savedValues.stopLossSpotProximityPct ||
    (isGlobalScope && scanMarketsDirty) ||
    lossStreakDirty;

  const handleSave = async () => {
    const payloadBase =
      editingScope === "global"
        ? { ...local }
        : (() => {
            const {
              maxOpenPositions: _globalOnlyPosition,
              minCloseHours: _globalOnlyMinCloseHours,
              shortTermMaxCloseHours: _globalOnlyShortTermMaxCloseHours,
              shortTermMinCloseMinutes: _globalOnlyShortTermMinCloseMinutes,
              minMinutesAfterOpen: _globalOnlyMinMinutesAfterOpen,
              minMinutesBeforeClose: _globalOnlyMinMinutesBeforeClose,
              maxMinutesToClose: _globalOnlyMaxMinutesToClose,
              disabledEntryHoursEt: _globalOnlyDisabledEntryHoursEt,
              entryHoursStrictModeEnabled:
                _globalOnlyEntryHoursStrictModeEnabled,
              entryHoursStrictMinStrikeDistancePct:
                _globalOnlyEntryHoursStrictMinStrikeDistancePct,
              totalCapitalLimit: _globalOnlyTotalCapitalLimit,
              lossStreakPauseEnabled: _globalOnlyLossStreakPause,
              lossStreakMinLosses: _globalOnlyLossStreakMin,
              lossStreakWindowMinutes: _globalOnlyLossStreakWin,
              lossStreakMaxLossAmount: _globalOnlyLossStreakMaxLossAmount,
              lossStreakAutoResumeAfterHours:
                _globalOnlyLossStreakAutoResumeAfterHours,
              cryptoEventPrefixes: _globalOnlyScanMarkets,
              ...rest
            } = local;
            return rest;
          })();
    const payload = Object.fromEntries(
      Object.entries(payloadBase).filter(([key, value]) => {
        if (key === "cryptoEventPrefixes") {
          return !cryptoPrefixesEqual(
            value as unknown as string[],
            savedValues.cryptoEventPrefixes,
          );
        }
        if (key === "disabledEntryHoursEt") {
          return !entryHoursEqual(
            value as unknown as number[],
            savedValues.disabledEntryHoursEt,
          );
        }
        return value !== (savedValues as Record<string, unknown>)[key];
      }),
    );
    if (Object.keys(payload).length === 0) {
      setUserEdited(false);
      setLocked(true);
      return;
    }
    await sendCommand({
      command: "update_config",
      marketScope: editingScope,
      overrides: payload,
    });
    setUserEdited(false);
    setLocked(true);
  };

  const handleRevert = () => {
    if (scopedCfg) {
      setLocal({
        maxPositionSize: scopedCfg.maxPositionSize,
        maxOpenPositions: scopedCfg.maxOpenPositions,
        dailyLossLimit: scopedCfg.dailyLossLimit,
        totalCapitalLimit: scopedCfg.totalCapitalLimit,
        minCloseHours: scopedCfg.minCloseHours ?? 24,
        shortTermMaxCloseHours: scopedCfg.shortTermMaxCloseHours ?? 12,
        shortTermMinCloseMinutes: scopedCfg.shortTermMinCloseMinutes ?? 5,
        minMinutesAfterOpen: scopedCfg.minMinutesAfterOpen ?? 0,
        minMinutesBeforeClose: scopedCfg.minMinutesBeforeClose ?? 2,
        maxMinutesToClose: scopedCfg.maxMinutesToClose ?? 15,
        disabledEntryHoursEt: normalizeEntryHoursEt(
          scopedCfg.disabledEntryHoursEt,
        ),
        entryHoursStrictModeEnabled:
          scopedCfg.entryHoursStrictModeEnabled ?? false,
        entryHoursStrictMinStrikeDistancePct:
          scopedCfg.entryHoursStrictMinStrikeDistancePct ?? 0.5,
        minStrikeDistancePct: scopedCfg.minStrikeDistancePct ?? 0.15,
        autoStrikeDistance: scopedCfg.autoStrikeDistance ?? false,
        autoStrikeDistanceAtrMultiple:
          scopedCfg.autoStrikeDistanceAtrMultiple ?? 1,
        maxSpread: scopedCfg.maxSpread ?? 0.06,
        maxDirectionalSpread: scopedCfg.maxDirectionalSpread ?? 0,
        minDisplacement: scopedCfg.minDisplacement ?? 0.005,
        minTrendStrength: scopedCfg.minTrendStrength ?? 0.6,
        topUpEnabled: scopedCfg.topUpEnabled ?? false,
        topUpCooldownSec: scopedCfg.topUpCooldownSec ?? 60,
        topUpMinCyclesSinceOpen: scopedCfg.topUpMinCyclesSinceOpen ?? 5,
        topUpMinMinutesSinceFirstOpen:
          scopedCfg.topUpMinMinutesSinceFirstOpen ?? 5,
        topUpMaxMinutesToClose: scopedCfg.topUpMaxMinutesToClose ?? 8,
        topUpMaxCount: scopedCfg.topUpMaxCount ?? 1,
        topUpEdgeMultiplier: scopedCfg.topUpEdgeMultiplier ?? 1.5,
        topUpTrendMultiplier: scopedCfg.topUpTrendMultiplier ?? 1.3,
        topUpMinSpotVsStrikePct: scopedCfg.topUpMinSpotVsStrikePct ?? 0.2,
        earlyTakeProfitEnabled: scopedCfg.earlyTakeProfitEnabled ?? false,
        earlyTakeProfitPrice: scopedCfg.earlyTakeProfitPrice ?? 0.95,
        earlyTakeProfitMinMinutesLeft:
          scopedCfg.earlyTakeProfitMinMinutesLeft ?? 8,
        earlyTakeProfitMaxSpotDistancePct:
          scopedCfg.earlyTakeProfitMaxSpotDistancePct ?? 0.03,
        earlyCutLossEnabled: scopedCfg.earlyCutLossEnabled ?? false,
        earlyCutLossPrice: scopedCfg.earlyCutLossPrice ?? 0.05,
        earlyCutLossMinMinutesLeft: scopedCfg.earlyCutLossMinMinutesLeft ?? 8,
        exitMonitorEnabled: scopedCfg.exitMonitorEnabled ?? true,
        stopLossPct: scopedCfg.stopLossPct ?? 18,
        stopLossSpotProximityPct: scopedCfg.stopLossSpotProximityPct ?? 0.5,
        cryptoEventPrefixes: normalizeCryptoPrefixes(
          scopedCfg.cryptoEventPrefixes?.length
            ? scopedCfg.cryptoEventPrefixes
            : DEFAULT_CRYPTO_EVENT_PREFIXES,
        ),
        highEdgeDeferEnabled: scopedCfg.highEdgeDeferEnabled ?? true,
        highEdgeDeferMinEdgePct: scopedCfg.highEdgeDeferMinEdgePct ?? 20,
        highEdgeDeferMaxMarketAgeMinutes:
          scopedCfg.highEdgeDeferMaxMarketAgeMinutes ?? 3,
        highEdgeDeferMinSpread: scopedCfg.highEdgeDeferMinSpread ?? 0.04,
        highEdgeDeferThinHistoryExtraSnapshots:
          scopedCfg.highEdgeDeferThinHistoryExtraSnapshots ?? 0,
        positionSizingMode: scopedCfg.positionSizingMode ?? "edge",
        positionSizingTrendWeight: scopedCfg.positionSizingTrendWeight ?? 0.5,
        positionSizingSpreadRef: scopedCfg.positionSizingSpreadRef ?? 0.15,
        lossStreakPauseEnabled: scopedCfg.lossStreakPauseEnabled ?? false,
        lossStreakMinLosses: scopedCfg.lossStreakMinLosses ?? 3,
        lossStreakWindowMinutes: scopedCfg.lossStreakWindowMinutes ?? 60,
        lossStreakMaxLossAmount: scopedCfg.lossStreakMaxLossAmount ?? 50,
        lossStreakAutoResumeAfterHours: clampLossStreakAutoResumeHours(
          scopedCfg.lossStreakAutoResumeAfterHours,
        ),
        minEntryImpliedAsk: scopedCfg.minEntryImpliedAsk ?? 0.55,
        maxEntryImpliedAsk: scopedCfg.maxEntryImpliedAsk ?? 0.88,
        cheapEntryMaxImpliedAsk: scopedCfg.cheapEntryMaxImpliedAsk ?? 0.65,
        cheapEntryMinEdgeMultiplier:
          scopedCfg.cheapEntryMinEdgeMultiplier ?? 1.5,
        cheapEntryMinTrendStrengthMultiplier:
          scopedCfg.cheapEntryMinTrendStrengthMultiplier ?? 1.2,
      });
    }
    setUserEdited(false);
    setLocked(true);
  };

  const update = (key: keyof typeof local) => (v: number) => {
    setUserEdited(true);
    setLocal((prev) => ({ ...prev, [key]: v }));
  };
  const scopeChips = DASHBOARD_SCOPE_OPTIONS.map((opt) => {
    const selected = editingScope === opt.scope;
    return (
      <Pressable
        key={opt.scope}
        style={[styles.scopeChip, selected && styles.scopeChipSelected]}
        onPress={() => {
          setEditingScope(opt.scope);
          setUserEdited(false);
        }}
      >
        <Text
          style={[
            styles.scopeChipLabel,
            selected && styles.scopeChipLabelSelected,
          ]}
        >
          {opt.label}
        </Text>
      </Pressable>
    );
  });

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.titleRow,
          useMobileHeaderLayout && styles.titleRowMobile,
        ]}
      >
        <Pressable
          style={[
            styles.sectionFoldHeader,
            styles.dashboardTitleFold,
            !collapsed && styles.sectionFoldHeaderExpanded,
          ]}
          onPress={() => setCollapsed((v) => !v)}
        >
          <Ionicons
            name={collapsed ? "chevron-forward" : "chevron-down"}
            size={14}
            color="#9ca3af"
          />
          <Text style={styles.sectionFoldTitle}>CONTROLS</Text>
        </Pressable>
        {useMobileHeaderLayout ? (
          <Pressable
            style={[
              styles.lockBtn,
              !locked && styles.lockBtnUnlocked,
              useMobileHeaderLayout && styles.lockBtnMobile,
            ]}
            onPress={() => {
              if (!locked && hasChanges) {
                handleRevert();
              }
              setLocked((v) => !v);
            }}
          >
            <Ionicons
              name={locked ? "lock-closed" : "lock-open"}
              size={12}
              color={locked ? "#6b7280" : "#f59e0b"}
            />
            <Text
              style={[styles.lockLabel, !locked && styles.lockLabelUnlocked]}
            >
              {locked ? "Locked" : "Unlocked"}
            </Text>
          </Pressable>
        ) : (
          <View style={styles.titleActions}>
            {!locked && <View style={styles.scopeRow}>{scopeChips}</View>}
            <Pressable
              style={[styles.lockBtn, !locked && styles.lockBtnUnlocked]}
              onPress={() => {
                if (!locked && hasChanges) {
                  handleRevert();
                }
                setLocked((v) => !v);
              }}
            >
              <Ionicons
                name={locked ? "lock-closed" : "lock-open"}
                size={12}
                color={locked ? "#6b7280" : "#f59e0b"}
              />
              <Text
                style={[styles.lockLabel, !locked && styles.lockLabelUnlocked]}
              >
                {locked ? "Locked" : "Unlocked"}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
      {useMobileHeaderLayout && !locked && (
        <View style={[styles.scopeRow, styles.scopeRowMobileBelow]}>
          {scopeChips}
        </View>
      )}

      {!collapsed && (
        <>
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
              CASH_LIMIT_KEYS.filter(
                (key) => isGlobalScope || key !== "totalCapitalLimit",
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
                    disabled={locked}
                  />
                );
              })}
          </View>

          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="LOSS-STREAK AUTO-PAUSE"
                    expanded={sectionsOpen.lossStreak}
                    onToggle={() => toggleSection("lossStreak")}
                  />
                </View>
                {sectionsOpen.lossStreak && lossStreakDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.lossStreak && (
                <>
                  <Text style={styles.scanMarketsHint}>
                    Pauses the bot when enough settled trades with negative P&L
                    occur within a rolling time window (same mode as
                    paper/live).
                  </Text>
                  <View style={styles.sectionToggleRow}>
                    <View style={styles.sectionTitleWithBadge}>
                      <View style={styles.toggleTitleCol}>
                        <Text style={styles.sectionHeaderInline}>
                          Enable loss-streak auto-pause
                        </Text>
                        <Text style={styles.toggleRowSublabel}>
                          Uses each trade&apos;s settled time; counts losses in
                          the last window minutes.
                        </Text>
                      </View>
                    </View>
                    <View style={styles.sectionToggleRight}>
                      {local.lossStreakPauseEnabled !==
                        savedValues.lossStreakPauseEnabled && (
                        <View style={styles.dirtyDot} />
                      )}
                      <Pressable
                        style={[
                          styles.toggleTrack,
                          styles.toggleTrackSmall,
                          local.lossStreakPauseEnabled && styles.toggleTrackOn,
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
                      </Pressable>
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
                        disabled={locked || !local.lossStreakPauseEnabled}
                      />
                    );
                  })}
                </>
              )}
            </View>
          )}

          {isGlobalScope && (
            <View style={styles.groupCard}>
              <View style={styles.scanMarketsFoldRow}>
                <View style={styles.scanMarketsFoldTitle}>
                  <SectionFoldHeader
                    title="POSITION LIMITS"
                    expanded={sectionsOpen.positionLimits}
                    onToggle={() => toggleSection("positionLimits")}
                  />
                </View>
                {sectionsOpen.positionLimits && positionLimitsDirty && (
                  <View style={styles.dirtyDot} />
                )}
              </View>
              {sectionsOpen.positionLimits &&
                POSITION_LIMIT_KEYS.map((key) => {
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
                      <Pressable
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
                      </Pressable>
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
                        <Pressable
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
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}
            </View>
          )}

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
                  ATR multiple × ATR%). Requires Coinbase enabled.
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
                    <Pressable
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
                    </Pressable>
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
                      <Pressable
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
                      </Pressable>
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
                    <Pressable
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
                    </Pressable>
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
                        <Pressable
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
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
            </View>
          )}

          <View style={styles.groupCard}>
            <SectionFoldHeader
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
                    <Pressable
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
                    </Pressable>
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

          <View style={styles.groupCard}>
            <SectionFoldHeader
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
                    {(local.exitMonitorEnabled !==
                      savedValues.exitMonitorEnabled ||
                      local.stopLossPct !== savedValues.stopLossPct ||
                      local.stopLossSpotProximityPct !==
                        savedValues.stopLossSpotProximityPct) && (
                      <View style={styles.dirtyDot} />
                    )}
                    <Pressable
                      style={[
                        styles.toggleTrack,
                        styles.toggleTrackSmall,
                        local.exitMonitorEnabled && styles.toggleTrackOn,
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
                          local.exitMonitorEnabled && styles.toggleThumbSmallOn,
                        ]}
                      />
                    </Pressable>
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

          <View style={styles.groupCard}>
            <SectionFoldHeader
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
                        {local.earlyTakeProfitEnabled ? "ENABLED" : "DISABLED"}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.sectionToggleRight}>
                    {local.earlyTakeProfitEnabled !==
                      savedValues.earlyTakeProfitEnabled && (
                      <View style={styles.dirtyDot} />
                    )}
                    <Pressable
                      style={[
                        styles.toggleTrack,
                        styles.toggleTrackSmall,
                        local.earlyTakeProfitEnabled && styles.toggleTrackOn,
                        locked && { opacity: 0.45 },
                      ]}
                      onPress={() => {
                        if (locked) return;
                        setUserEdited(true);
                        setLocal((prev) => ({
                          ...prev,
                          earlyTakeProfitEnabled: !prev.earlyTakeProfitEnabled,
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
                    </Pressable>
                  </View>
                </View>
                {EARLY_TP_CONTROLS.map((def) => (
                  <ControlRow
                    key={def.key}
                    def={def}
                    value={local[def.key]}
                    savedValue={savedValues[def.key]}
                    onChange={update(def.key)}
                    disabled={locked || !local.earlyTakeProfitEnabled}
                  />
                ))}
              </>
            )}
          </View>

          <View style={styles.groupCard}>
            <SectionFoldHeader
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
                        {local.earlyCutLossEnabled ? "ENABLED" : "DISABLED"}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.sectionToggleRight}>
                    {local.earlyCutLossEnabled !==
                      savedValues.earlyCutLossEnabled && (
                      <View style={styles.dirtyDot} />
                    )}
                    <Pressable
                      style={[
                        styles.toggleTrack,
                        styles.toggleTrackSmall,
                        local.earlyCutLossEnabled && styles.toggleTrackOn,
                        locked && { opacity: 0.45 },
                      ]}
                      onPress={() => {
                        if (locked) return;
                        setUserEdited(true);
                        setLocal((prev) => ({
                          ...prev,
                          earlyCutLossEnabled: !prev.earlyCutLossEnabled,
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
                    </Pressable>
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

          {!locked && (
            <View style={styles.buttonRow}>
              <Pressable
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
              </Pressable>
              <Pressable
                style={[
                  styles.button,
                  styles.saveButton,
                  (!hasChanges || isLoading) && styles.buttonDisabled,
                ]}
                onPress={handleSave}
                disabled={!hasChanges || isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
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
              </Pressable>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#111827",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#1f2937",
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
    borderColor: "#374151",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  scopeChipSelected: {
    borderColor: "#10b981",
    backgroundColor: "rgba(16, 185, 129, 0.12)",
  },
  scopeChipLabel: {
    color: "#9ca3af",
    fontSize: 9,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  scopeChipLabelSelected: {
    color: "#10b981",
  },
  /** Tap target for collapsing the whole dashboard; chevron/title match SectionFoldHeader. */
  dashboardTitleFold: {
    flex: 1,
    minWidth: 0,
    marginBottom: 0,
  },
  sectionHeader: {
    color: "#6b7280",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
    marginTop: 12,
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  riskSubsectionHeader: {
    color: "#6b7280",
    fontSize: 9,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 8,
    marginBottom: 2,
    letterSpacing: 0.5,
  },
  groupCard: {
    borderWidth: 1,
    borderColor: "#1f2937",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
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
    color: "#6b7280",
    fontSize: 8,
    fontFamily: "monospace",
    marginBottom: 8,
    lineHeight: 12,
  },
  toggleTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  toggleRowSublabel: {
    color: "#6b7280",
    fontSize: 7,
    fontFamily: "monospace",
    marginTop: 3,
    lineHeight: 11,
  },
  scanMarketRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#1f2937",
  },
  scanMarketLabelCol: {
    flex: 1,
    marginRight: 8,
  },
  scanMarketLabel: {
    color: "#d1d5db",
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  scanMarketPrefix: {
    color: "#6b7280",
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
  sectionFoldHeaderExpanded: {},
  sectionFoldTitle: {
    color: "#6b7280",
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.5,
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
    color: "#6b7280",
    fontSize: 9,
    fontWeight: "600",
    fontFamily: "monospace",
    letterSpacing: 0.5,
  },
  ruleStatusBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 3,
  },
  ruleStatusBadgeOn: {
    backgroundColor: "#14532d",
  },
  ruleStatusBadgeOff: {
    backgroundColor: "#374151",
  },
  ruleStatusBadgeText: {
    fontSize: 7,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 0.3,
  },
  ruleStatusBadgeTextOn: {
    color: "#4ade80",
  },
  ruleStatusBadgeTextOff: {
    color: "#9ca3af",
  },
  lockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#374151",
  },
  lockBtnMobile: {
    marginLeft: "auto",
    alignSelf: "center",
  },
  lockBtnUnlocked: {
    borderColor: "#f59e0b",
    backgroundColor: "rgba(245, 158, 11, 0.1)",
  },
  lockLabel: {
    color: "#6b7280",
    fontSize: 10,
    fontWeight: "600",
    fontFamily: "monospace",
  },
  lockLabelUnlocked: {
    color: "#f59e0b",
  },
  controlRow: {
    marginBottom: 16,
  },
  controlHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  controlLabel: {
    color: "#d1d5db",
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
    color: "#94a3b8",
    fontSize: 10,
    lineHeight: 14,
  },
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#f59e0b",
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
    color: "#e5e7eb",
    fontSize: 14,
    fontFamily: "monospace",
    fontWeight: "700",
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: "#1f2937",
    borderRadius: 4,
    textAlign: "right",
    overflow: "hidden",
  },
  controlValueDirty: {
    color: "#fbbf24",
  },
  controlValueInput: {
    color: "#fbbf24",
    fontSize: 14,
    fontFamily: "monospace",
    fontWeight: "700",
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: "#1f2937",
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#3b82f6",
    textAlign: "right",
    width: 72,
  },
  rangeLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 2,
  },
  rangeLabel: {
    color: "#6b7280",
    fontSize: 9,
    fontFamily: "monospace",
  },
  sliderTrackOuter: {
    height: 28,
    justifyContent: "center",
  },
  sliderTrackBg: {
    width: "100%",
    height: 6,
    backgroundColor: "#374151",
    borderRadius: 3,
    overflow: "hidden",
  },
  sliderTrackFill: {
    height: "100%",
    backgroundColor: "#3b82f6",
    borderRadius: 3,
  },
  sliderThumb: {
    position: "absolute",
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#e5e7eb",
    borderWidth: 2,
    borderColor: "#3b82f6",
    marginLeft: -9,
    top: 5,
  },
  buttonRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  button: {
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 6,
    minWidth: 80,
    alignItems: "center",
  },
  revertButton: {
    backgroundColor: "#374151",
  },
  saveButton: {
    backgroundColor: "#10b981",
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  buttonText: {
    color: "#e5e7eb",
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
  },
  saveButtonText: {
    color: "#fff",
  },
  buttonTextDisabled: {
    color: "#9ca3af",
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
    backgroundColor: "#374151",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  toggleTrackOn: {
    backgroundColor: "#10b981",
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#9ca3af",
  },
  toggleThumbOn: {
    alignSelf: "flex-end",
    backgroundColor: "#fff",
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
    backgroundColor: "#fff",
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
