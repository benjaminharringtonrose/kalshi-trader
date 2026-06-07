import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useSelector } from "react-redux";
import { selectBotConfig } from "../store/selectors";
import {
  useControlsDashboard,
  type DashboardScope,
} from "../hooks/useControlsDashboard";
import type { SectionKey } from "../components/ControlsDashboard/types";
import {
  CASH_LIMIT_KEYS,
  ENTRY_GUARD_KEYS,
  ENTRY_PRICE_KEYS,
  HIGH_EDGE_DEFER_SLIDER_KEYS,
  POSITION_LIMIT_KEYS,
  POSITION_SIZING_SLIDER_KEYS,
  RSI_EXHAUSTION_GATE_KEYS,
  TIME_WINDOW_KEYS,
  TOP_UP_KEYS,
  LOSS_STREAK_SLIDER_KEYS,
} from "../components/ControlsDashboard/constants";
import type { ControlsFormState } from "../components/ControlsDashboard/utils";

type ControlsDashboardReturn = ReturnType<typeof useControlsDashboard>;

export type ControlsFormContextValue = ControlsDashboardReturn & {
  scopeSheetOpen: boolean;
  openScopeSheet: () => void;
  closeScopeSheet: () => void;
  getSectionDirty: (section: SectionKey) => boolean;
  revertSection: (section: SectionKey) => void;
  earlyTpDirty: boolean;
  earlyClDirty: boolean;
};

const ControlsFormContext = createContext<ControlsFormContextValue | null>(null);

function computeEarlyTpDirty(
  local: ControlsFormState,
  savedValues: ControlsFormState,
  isGlobalScope: boolean,
): boolean {
  return (
    isGlobalScope &&
    (local.earlyTakeProfitEnabled !== savedValues.earlyTakeProfitEnabled ||
      local.earlyTakeProfitPrice !== savedValues.earlyTakeProfitPrice ||
      local.earlyTakeProfitMinMinutesLeft !==
        savedValues.earlyTakeProfitMinMinutesLeft ||
      local.earlyTakeProfitMaxSpotDistancePct !==
        savedValues.earlyTakeProfitMaxSpotDistancePct)
  );
}

function computeEarlyClDirty(
  local: ControlsFormState,
  savedValues: ControlsFormState,
  isGlobalScope: boolean,
): boolean {
  return (
    isGlobalScope &&
    (local.earlyCutLossEnabled !== savedValues.earlyCutLossEnabled ||
      local.earlyCutLossPrice !== savedValues.earlyCutLossPrice ||
      local.earlyCutLossMinMinutesLeft !==
        savedValues.earlyCutLossMinMinutesLeft)
  );
}

export function ControlsFormProvider({ children }: { children: ReactNode }) {
  const cfg = useSelector(selectBotConfig);
  const dashboard = useControlsDashboard(cfg);
  const [scopeSheetOpen, setScopeSheetOpen] = useState(false);

  const openScopeSheet = useCallback(() => setScopeSheetOpen(true), []);
  const closeScopeSheet = useCallback(() => setScopeSheetOpen(false), []);

  const earlyTpDirty = useMemo(
    () =>
      computeEarlyTpDirty(
        dashboard.local,
        dashboard.savedValues,
        dashboard.isGlobalScope,
      ),
    [dashboard.local, dashboard.savedValues, dashboard.isGlobalScope],
  );

  const earlyClDirty = useMemo(
    () =>
      computeEarlyClDirty(
        dashboard.local,
        dashboard.savedValues,
        dashboard.isGlobalScope,
      ),
    [dashboard.local, dashboard.savedValues, dashboard.isGlobalScope],
  );

  const getSectionDirty = useCallback(
    (section: SectionKey): boolean => {
      const d = dashboard;
      switch (section) {
        case "cashLimits":
          return d.cashLimitsDirty;
        case "timeWindows":
          return d.timeWindowsDirty;
        case "disabledHours":
          return d.disabledHoursDirty || d.strictHoursConfigDirty;
        case "entryGuards":
          return d.entryGuardsDirty;
        case "impliedAsk":
          return d.impliedAskSectionDirty;
        case "positionSizing":
          return d.positionSizingSectionDirty;
        case "rsiExhaustionGate":
          return d.rsiExhaustionGateSectionDirty;
        case "highEdgeDefer":
          return d.highEdgeDeferSectionDirty;
        case "scanMarkets":
          return d.scanMarketsDirty;
        case "notifications":
          return d.notificationsSectionDirty;
        case "aiModel":
          return d.aiModelDirty;
        case "positionLimits":
          return d.positionLimitsDirty;
        case "lossStreak":
          return d.lossStreakDirty;
        case "topUp":
          return d.topUpSectionDirty;
        case "stopLoss":
          return d.stopLossSectionDirty;
        case "earlyTp":
          return earlyTpDirty;
        case "earlyCl":
          return earlyClDirty;
        default:
          return false;
      }
    },
    [dashboard, earlyTpDirty, earlyClDirty],
  );

  const revertSection = useCallback(
    (section: SectionKey) => {
      const { savedValues, setLocal, setUserEdited } = dashboard;
      setLocal((prev) => {
        const next = { ...prev };
        const assignKeys = (keys: readonly (keyof ControlsFormState)[]) => {
          for (const k of keys) {
            (next as Record<string, unknown>)[k] = savedValues[k];
          }
        };
        switch (section) {
          case "cashLimits":
            assignKeys(CASH_LIMIT_KEYS);
            break;
          case "timeWindows":
            assignKeys(TIME_WINDOW_KEYS);
            break;
          case "disabledHours":
            next.disabledEntryHoursEt = [...savedValues.disabledEntryHoursEt];
            next.entryHoursStrictModeEnabled =
              savedValues.entryHoursStrictModeEnabled;
            next.entryHoursStrictMinStrikeDistancePct =
              savedValues.entryHoursStrictMinStrikeDistancePct;
            break;
          case "entryGuards":
            assignKeys(ENTRY_GUARD_KEYS);
            next.dualLegEdgeSelectionEnabled =
              savedValues.dualLegEdgeSelectionEnabled;
            break;
          case "impliedAsk":
            assignKeys(ENTRY_PRICE_KEYS);
            break;
          case "positionSizing":
            next.positionSizingMode = savedValues.positionSizingMode;
            assignKeys(POSITION_SIZING_SLIDER_KEYS);
            break;
          case "rsiExhaustionGate":
            next.rsiExhaustionGateEnabled = savedValues.rsiExhaustionGateEnabled;
            assignKeys(RSI_EXHAUSTION_GATE_KEYS);
            break;
          case "highEdgeDefer":
            next.highEdgeDeferEnabled = savedValues.highEdgeDeferEnabled;
            assignKeys(HIGH_EDGE_DEFER_SLIDER_KEYS);
            break;
          case "scanMarkets":
            next.cryptoEventPrefixes = [...savedValues.cryptoEventPrefixes];
            break;
          case "notifications":
            next.spotMovePushEnabled = savedValues.spotMovePushEnabled;
            next.spotMovePushWatchPrefixes = [
              ...savedValues.spotMovePushWatchPrefixes,
            ];
            next.spotMovePushMinMovePctByPrefix = {
              ...savedValues.spotMovePushMinMovePctByPrefix,
            };
            break;
          case "aiModel":
            next.aiModelBlockInBandLosses =
              savedValues.aiModelBlockInBandLosses;
            next.aiModelConfidenceThreshold =
              savedValues.aiModelConfidenceThreshold;
            next.aiModelConfidenceLowerBound =
              savedValues.aiModelConfidenceLowerBound;
            next.aiModelConfidenceUpperBound =
              savedValues.aiModelConfidenceUpperBound;
            next.aiDecisionMultiplier = savedValues.aiDecisionMultiplier;
            next.aiLossDecisionMultiplier = savedValues.aiLossDecisionMultiplier;
            break;
          case "positionLimits":
            assignKeys(POSITION_LIMIT_KEYS);
            break;
          case "lossStreak":
            next.lossStreakPauseEnabled = savedValues.lossStreakPauseEnabled;
            assignKeys(LOSS_STREAK_SLIDER_KEYS);
            break;
          case "topUp":
            next.topUpEnabled = savedValues.topUpEnabled;
            assignKeys(TOP_UP_KEYS);
            break;
          case "stopLoss":
            next.exitMonitorEnabled = savedValues.exitMonitorEnabled;
            next.stopLossPct = savedValues.stopLossPct;
            next.stopLossSpotProximityPct = savedValues.stopLossSpotProximityPct;
            break;
          case "earlyTp":
            next.earlyTakeProfitEnabled = savedValues.earlyTakeProfitEnabled;
            next.earlyTakeProfitPrice = savedValues.earlyTakeProfitPrice;
            next.earlyTakeProfitMinMinutesLeft =
              savedValues.earlyTakeProfitMinMinutesLeft;
            next.earlyTakeProfitMaxSpotDistancePct =
              savedValues.earlyTakeProfitMaxSpotDistancePct;
            break;
          case "earlyCl":
            next.earlyCutLossEnabled = savedValues.earlyCutLossEnabled;
            next.earlyCutLossPrice = savedValues.earlyCutLossPrice;
            next.earlyCutLossMinMinutesLeft =
              savedValues.earlyCutLossMinMinutesLeft;
            break;
          default:
            break;
        }
        return next;
      });
      setUserEdited(false);
    },
    [dashboard],
  );

  const value = useMemo(
    (): ControlsFormContextValue => ({
      ...dashboard,
      scopeSheetOpen,
      openScopeSheet,
      closeScopeSheet,
      getSectionDirty,
      revertSection,
      earlyTpDirty,
      earlyClDirty,
    }),
    [
      dashboard,
      scopeSheetOpen,
      openScopeSheet,
      closeScopeSheet,
      getSectionDirty,
      revertSection,
      earlyTpDirty,
      earlyClDirty,
    ],
  );

  return (
    <ControlsFormContext.Provider value={value}>
      {children}
    </ControlsFormContext.Provider>
  );
}

export function useControlsForm(): ControlsFormContextValue {
  const ctx = useContext(ControlsFormContext);
  if (!ctx) {
    throw new Error("useControlsForm must be used within ControlsFormProvider");
  }
  return ctx;
}

export type { DashboardScope, SectionKey };
