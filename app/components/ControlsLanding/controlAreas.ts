import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";
import type { ControlsStackParamList } from "../../navigation/TabStacks";
import type { SectionKey } from "../ControlsDashboard/types";

export type ControlAreaRoute = keyof ControlsStackParamList;

export type ControlAreaConfig = {
  sectionKey: SectionKey;
  route: ControlAreaRoute;
  title: string;
  description: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  overview: string;
  globalOnly?: boolean;
  marketOnly?: boolean;
};

export const CONTROL_AREAS: ControlAreaConfig[] = [
  {
    sectionKey: "cashLimits",
    route: "ControlsCashLimits",
    title: "Cash Limits",
    description: "Set position, loss, and capital limits.",
    icon: "cash-outline",
    overview:
      "Protect your capital by setting limits that keep you in control.",
    globalOnly: true,
  },
  {
    sectionKey: "timeWindows",
    route: "ControlsTimeWindows",
    title: "Time Windows",
    description: "Define when entries are allowed.",
    icon: "time-outline",
    overview: "Control entry timing relative to market open and close.",
    globalOnly: true,
  },
  {
    sectionKey: "disabledHours",
    route: "ControlsRestrictedHours",
    title: "Restricted Entry Hours (ET)",
    description: "Block or restrict entries during specific hours.",
    icon: "lock-closed-outline",
    overview:
      "Toggle ET hours to block entries or allow strict-mode exceptions.",
    globalOnly: true,
  },
  {
    sectionKey: "entryGuards",
    route: "ControlsEntryGuards",
    title: "Entry Guards",
    description: "Strike distance, spread, and trend gates.",
    icon: "shield-outline",
    overview: "Per-market entry gates for strike, spread, and trend.",
    marketOnly: true,
  },
  {
    sectionKey: "impliedAsk",
    route: "ControlsImpliedAsk",
    title: "Implied Ask & Cheap Entry",
    description: "Control implied conditions for entries.",
    icon: "pulse-outline",
    overview: "Tune implied-ask bands and cheap-entry multipliers.",
  },
  {
    sectionKey: "positionSizing",
    route: "ControlsPositionSizing",
    title: "Position Sizing",
    description: "Edge vs trend+spread sizing per asset.",
    icon: "resize-outline",
    overview: "Per-market sizing mode and trend/spread weights.",
    marketOnly: true,
  },
  {
    sectionKey: "rsiExhaustionGate",
    route: "ControlsRsiExhaustion",
    title: "RSI Exhaustion Gate",
    description: "Filter entries based on RSI conditions.",
    icon: "leaf-outline",
    overview: "Block YES/NO entries when spot RSI is exhausted.",
    globalOnly: true,
  },
  {
    sectionKey: "highEdgeDefer",
    route: "ControlsHighEdgeDefer",
    title: "High-Edge Early Defer",
    description: "Delay entries for higher quality setups.",
    icon: "rocket-outline",
    overview: "Defer very high edge soon after open when book is thin.",
    globalOnly: true,
  },
  {
    sectionKey: "scanMarkets",
    route: "ControlsScanMarkets",
    title: "Scan Markets",
    description: "Choose which markets to scan or trade.",
    icon: "scan-outline",
    overview: "Include or exclude crypto series from market scans.",
    globalOnly: true,
  },
  {
    sectionKey: "notifications",
    route: "ControlsNotifications",
    title: "Notifications",
    description: "Configure alerts and rule notifications.",
    icon: "notifications-outline",
    overview: "Spot-move push alerts per watched asset.",
    globalOnly: true,
  },
  {
    sectionKey: "aiModel",
    route: "ControlsAiModel",
    title: "AI Model",
    description: "Decision threshold, multipliers, and blocking.",
    icon: "sparkles-outline",
    overview: "GRU decision threshold and optional predicted-loss blocking.",
    globalOnly: true,
  },
  {
    sectionKey: "positionLimits",
    route: "ControlsMaxOpenPositions",
    title: "Max Open Positions",
    description: "Global concurrent position cap.",
    icon: "layers-outline",
    overview: "Cap open positions across all markets.",
    globalOnly: true,
  },
  {
    sectionKey: "lossStreak",
    route: "ControlsLossStreak",
    title: "Loss-Streak Auto-Pause",
    description: "Pause bot after clustered losses.",
    icon: "pause-circle-outline",
    overview: "Auto-pause when losses cluster in a rolling window.",
    globalOnly: true,
  },
  {
    sectionKey: "topUp",
    route: "ControlsTopUp",
    title: "Top-Up",
    description: "Add-to-position rules and limits.",
    icon: "add-circle-outline",
    overview: "Enable and tune top-up entries on open trades.",
  },
  {
    sectionKey: "stopLoss",
    route: "ControlsStopLoss",
    title: "Stop-Loss",
    description: "Exit monitor and stop-loss thresholds.",
    icon: "stop-circle-outline",
    overview: "Spot-proximity and P&L stop-loss while position is open.",
    globalOnly: true,
  },
  {
    sectionKey: "earlyTp",
    route: "ControlsEarlyTp",
    title: "Early Take-Profit",
    description: "Lock profit before settlement.",
    icon: "trending-up-outline",
    overview: "Early exit when contract price reaches target.",
    globalOnly: true,
  },
  {
    sectionKey: "earlyCl",
    route: "ControlsEarlyCl",
    title: "Early Cut-Loss",
    description: "Cut losers before settlement.",
    icon: "trending-down-outline",
    overview: "Early exit to cap loss before market close.",
    globalOnly: true,
  },
];

export function controlAreaByRoute(
  route: ControlAreaRoute,
): ControlAreaConfig | undefined {
  return CONTROL_AREAS.find((a) => a.route === route);
}
