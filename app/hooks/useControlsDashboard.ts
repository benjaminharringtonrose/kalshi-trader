import { useCallback, useEffect, useMemo, useState } from "react";
import type { RuntimeConfig } from "../utils/types";
import { FIFTEEN_MINUTE_SCANNER_DEFAULTS } from "../utils/fifteenMinuteDefaults";
import { cryptoPrefixesEqual, spotMoveMinMovePctByPrefixEqual } from "../utils/scanMarkets";
import { useSendCommandMutation } from "../store/commandsApi";
import {
  CASH_LIMIT_KEYS,
  DASHBOARD_SCOPE_OPTIONS,
  ENTRY_GUARD_KEYS,
  ENTRY_PRICE_KEYS,
  HIGH_EDGE_DEFER_SLIDER_KEYS,
  RSI_EXHAUSTION_GATE_KEYS,
  INITIAL_SECTIONS_OPEN,
  POSITION_LIMIT_KEYS,
  POSITION_SIZING_SLIDER_KEYS,
  POSITION_SIZING_OVERRIDE_KEYS,
  TIME_WINDOW_KEYS,
  TOP_UP_KEYS,
} from "../components/ControlsDashboard/constants";
import type {
  DashboardScope,
  SectionKey,
} from "../components/ControlsDashboard/types";
import {
  applyGlobalOnlyEarlyExitFromRoot,
  createDefaultLocal,
  localFromRuntimeConfig,
  type ControlsFormState,
} from "../components/ControlsDashboard/utils";
import { entryHoursEqual } from "../components/ControlsDashboard/utils";

export type { DashboardScope, SectionKey };
export { DASHBOARD_SCOPE_OPTIONS };

/** Strike / spread / trend entry gates — editable only for per-market scope. */
const ENTRY_GUARD_FORM_KEYS = [
  ...ENTRY_GUARD_KEYS,
] as const;

function computeDirtyAndHasChanges(
  local: ControlsFormState,
  savedValues: ControlsFormState,
  isGlobalScope: boolean,
) {
  const cashLimitsDirty =
    isGlobalScope && CASH_LIMIT_KEYS.some((k) => local[k] !== savedValues[k]);
  const positionLimitsDirty =
    isGlobalScope &&
    POSITION_LIMIT_KEYS.some((k) => local[k] !== savedValues[k]);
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
    !isGlobalScope &&
    (ENTRY_GUARD_KEYS.some((k) => local[k] !== savedValues[k]) ||
      local.dualLegEdgeSelectionEnabled !==
        savedValues.dualLegEdgeSelectionEnabled);

  const highEdgeDeferSectionDirty =
    isGlobalScope &&
    (local.highEdgeDeferEnabled !== savedValues.highEdgeDeferEnabled ||
      HIGH_EDGE_DEFER_SLIDER_KEYS.some((k) => local[k] !== savedValues[k]));

  const rsiExhaustionGateSectionDirty =
    isGlobalScope &&
    RSI_EXHAUSTION_GATE_KEYS.some((k) => local[k] !== savedValues[k]);

  const positionSizingSectionDirty =
    !isGlobalScope &&
    (local.positionSizingMode !== savedValues.positionSizingMode ||
      POSITION_SIZING_SLIDER_KEYS.some((k) => local[k] !== savedValues[k]));

  const topUpSectionDirty =
    local.topUpEnabled !== savedValues.topUpEnabled ||
    TOP_UP_KEYS.some((k) => local[k] !== savedValues[k]);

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
  const aiModelDirty =
    isGlobalScope &&
    (local.aiModelBlockInBandLosses !== savedValues.aiModelBlockInBandLosses ||
      local.aiModelConfidenceThreshold !==
        savedValues.aiModelConfidenceThreshold ||
      local.aiModelConfidenceLowerBound !==
        savedValues.aiModelConfidenceLowerBound ||
      local.aiModelConfidenceUpperBound !==
        savedValues.aiModelConfidenceUpperBound ||
      local.aiDecisionMultiplier !== savedValues.aiDecisionMultiplier);

  const notificationsSectionDirty =
    isGlobalScope &&
    (local.spotMovePushEnabled !== savedValues.spotMovePushEnabled ||
      !spotMoveMinMovePctByPrefixEqual(
        local.spotMovePushMinMovePctByPrefix,
        savedValues.spotMovePushMinMovePctByPrefix,
      ) ||
      !cryptoPrefixesEqual(
        local.spotMovePushWatchPrefixes,
        savedValues.spotMovePushWatchPrefixes,
      ));

  const stopLossSectionDirty =
    isGlobalScope &&
    (local.exitMonitorEnabled !== savedValues.exitMonitorEnabled ||
      local.stopLossPct !== savedValues.stopLossPct ||
      local.stopLossSpotProximityPct !== savedValues.stopLossSpotProximityPct);

  const earlyExitRulesDirty =
    isGlobalScope &&
    (local.earlyTakeProfitEnabled !== savedValues.earlyTakeProfitEnabled ||
      local.earlyTakeProfitPrice !== savedValues.earlyTakeProfitPrice ||
      local.earlyTakeProfitMinMinutesLeft !==
        savedValues.earlyTakeProfitMinMinutesLeft ||
      local.earlyTakeProfitMaxSpotDistancePct !==
        savedValues.earlyTakeProfitMaxSpotDistancePct ||
      local.earlyCutLossEnabled !== savedValues.earlyCutLossEnabled ||
      local.earlyCutLossPrice !== savedValues.earlyCutLossPrice ||
      local.earlyCutLossMinMinutesLeft !==
        savedValues.earlyCutLossMinMinutesLeft);

  const positionRulesSectionDirty =
    topUpSectionDirty ||
    stopLossSectionDirty ||
    earlyExitRulesDirty ||
    positionLimitsDirty ||
    lossStreakDirty ||
    aiModelDirty;

  const hasChanges =
    (isGlobalScope && local.maxPositionSize !== savedValues.maxPositionSize) ||
    positionLimitsDirty ||
    (isGlobalScope && local.dailyLossLimit !== savedValues.dailyLossLimit) ||
    (isGlobalScope &&
      local.totalCapitalLimit !== savedValues.totalCapitalLimit) ||
    (isGlobalScope &&
      (local.minMinutesAfterOpen !== savedValues.minMinutesAfterOpen ||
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
    (!isGlobalScope &&
      (local.minStrikeDistancePct !== savedValues.minStrikeDistancePct ||
        local.maxSpread !== savedValues.maxSpread ||
        local.maxDirectionalSpread !== savedValues.maxDirectionalSpread ||
        local.minDisplacement !== savedValues.minDisplacement ||
        local.minTrendStrength !== savedValues.minTrendStrength ||
        local.volumeMinTrendForEntry !== savedValues.volumeMinTrendForEntry)) ||
    local.minEntryImpliedAsk !== savedValues.minEntryImpliedAsk ||
    local.maxEntryImpliedAsk !== savedValues.maxEntryImpliedAsk ||
    local.cheapEntryMaxImpliedAsk !== savedValues.cheapEntryMaxImpliedAsk ||
    local.cheapEntryMinEdgeMultiplier !==
      savedValues.cheapEntryMinEdgeMultiplier ||
    local.cheapEntryMinTrendStrengthMultiplier !==
      savedValues.cheapEntryMinTrendStrengthMultiplier ||
    (!isGlobalScope &&
      (local.positionSizingMode !== savedValues.positionSizingMode ||
        POSITION_SIZING_SLIDER_KEYS.some((k) => local[k] !== savedValues[k]))) ||
    highEdgeDeferSectionDirty ||
    rsiExhaustionGateSectionDirty ||
    topUpSectionDirty ||
    (isGlobalScope &&
      (local.earlyTakeProfitEnabled !== savedValues.earlyTakeProfitEnabled ||
        local.earlyTakeProfitPrice !== savedValues.earlyTakeProfitPrice ||
        local.earlyTakeProfitMinMinutesLeft !==
          savedValues.earlyTakeProfitMinMinutesLeft ||
        local.earlyTakeProfitMaxSpotDistancePct !==
          savedValues.earlyTakeProfitMaxSpotDistancePct ||
        local.earlyCutLossEnabled !== savedValues.earlyCutLossEnabled ||
        local.earlyCutLossPrice !== savedValues.earlyCutLossPrice ||
        local.earlyCutLossMinMinutesLeft !==
          savedValues.earlyCutLossMinMinutesLeft)) ||
    stopLossSectionDirty ||
    (isGlobalScope && scanMarketsDirty) ||
    lossStreakDirty ||
    aiModelDirty ||
    notificationsSectionDirty;

  return {
    cashLimitsDirty,
    positionLimitsDirty,
    timeWindowsDirty,
    disabledHoursDirty,
    strictHoursConfigDirty,
    impliedAskSectionDirty,
    entryGuardsDirty,
    highEdgeDeferSectionDirty,
    rsiExhaustionGateSectionDirty,
    positionSizingSectionDirty,
    topUpSectionDirty,
    scanMarketsDirty,
    lossStreakDirty,
    aiModelDirty,
    notificationsSectionDirty,
    stopLossSectionDirty,
    positionRulesSectionDirty,
    hasChanges,
  };
}

export function useControlsDashboard(cfg: RuntimeConfig | null) {
  const [sendCommand, { isLoading }] = useSendCommandMutation();
  const [editingScope, setEditingScope] = useState<DashboardScope>("global");
  const [locked, setLocked] = useState(true);
  const [sectionsOpen, setSectionsOpen] = useState<Record<SectionKey, boolean>>(
    INITIAL_SECTIONS_OPEN,
  );
  const [local, setLocal] = useState(createDefaultLocal);
  const [userEdited, setUserEdited] = useState(false);

  const toggleSection = useCallback((key: SectionKey) => {
    setSectionsOpen((s) => ({ ...s, [key]: !s[key] }));
  }, []);

  const scopedCfg = useMemo(
    () =>
      cfg
        ? editingScope === "global"
          ? cfg
          : ({
              ...cfg,
              ...(cfg.perMarketOverrides?.[editingScope] ?? {}),
            } as RuntimeConfig)
        : null,
    [cfg, editingScope],
  );

  useEffect(() => {
    if (scopedCfg && !userEdited) {
      let next = localFromRuntimeConfig(scopedCfg);
      if (cfg && editingScope !== "global") {
        next = applyGlobalOnlyEarlyExitFromRoot(next, cfg);
      }
      setLocal(next);
    }
  }, [scopedCfg, cfg, editingScope, userEdited]);

  const savedValues: ControlsFormState = useMemo(() => {
    if (!scopedCfg) return local;
    let base = localFromRuntimeConfig(scopedCfg);
    if (cfg && editingScope !== "global") {
      base = applyGlobalOnlyEarlyExitFromRoot(base, cfg);
    }
    return base;
  }, [scopedCfg, cfg, editingScope, local]);

  const isGlobalScope = editingScope === "global";

  const {
    cashLimitsDirty,
    positionLimitsDirty,
    timeWindowsDirty,
    disabledHoursDirty,
    strictHoursConfigDirty,
    impliedAskSectionDirty,
    entryGuardsDirty,
    highEdgeDeferSectionDirty,
    rsiExhaustionGateSectionDirty,
    positionSizingSectionDirty,
    topUpSectionDirty,
    scanMarketsDirty,
    lossStreakDirty,
    aiModelDirty,
    notificationsSectionDirty,
    stopLossSectionDirty,
    positionRulesSectionDirty,
    hasChanges,
  } = useMemo(
    () => computeDirtyAndHasChanges(local, savedValues, isGlobalScope),
    [local, savedValues, isGlobalScope],
  );

  const handleRevert = useCallback(() => {
    if (scopedCfg) {
      let next = localFromRuntimeConfig(scopedCfg);
      if (cfg && editingScope !== "global") {
        next = applyGlobalOnlyEarlyExitFromRoot(next, cfg);
      }
      setLocal(next);
    }
    setUserEdited(false);
    setLocked(true);
  }, [scopedCfg, cfg, editingScope]);

  const handleSave = useCallback(async () => {
    const payloadBase =
      editingScope === "global"
        ? (() => {
            const merged = { ...local, ...FIFTEEN_MINUTE_SCANNER_DEFAULTS };
            const o = { ...merged };
            for (const k of ENTRY_GUARD_FORM_KEYS) {
              delete o[k];
            }
            for (const k of POSITION_SIZING_OVERRIDE_KEYS) {
              delete o[k as keyof typeof o];
            }
            return o;
          })()
        : (() => {
            const {
              maxPositionSize: _globalOnlyMaxPositionSize,
              dailyLossLimit: _globalOnlyDailyLossLimit,
              maxOpenPositions: _globalOnlyPosition,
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
              aiModelBlockInBandLosses: _globalOnlyAiModelBlockInBandLosses,
              aiModelConfidenceThreshold: _globalOnlyAiModelConfidenceThreshold,
              aiModelConfidenceLowerBound:
                _globalOnlyAiModelConfidenceLowerBound,
              aiModelConfidenceUpperBound:
                _globalOnlyAiModelConfidenceUpperBound,
              aiDecisionMultiplier: _globalOnlyAiDecisionMultiplier,
              cryptoEventPrefixes: _globalOnlyScanMarkets,
              highEdgeDeferEnabled: _globalOnlyHighEdgeDeferEnabled,
              rsiExhaustionGateEnabled: _globalOnlyRsiExhaustionGateEnabled,
              rsiExhaustionMaxEntry15mYes: _globalOnlyRsiExhaustionMaxEntry15mYes,
              highEdgeDeferMinEdgePct: _globalOnlyHighEdgeDeferMinEdgePct,
              highEdgeDeferMaxMarketAgeMinutes:
                _globalOnlyHighEdgeDeferMaxMarketAgeMinutes,
              highEdgeDeferMinSpread: _globalOnlyHighEdgeDeferMinSpread,
              highEdgeDeferThinHistoryExtraSnapshots:
                _globalOnlyHighEdgeDeferThinHistoryExtraSnapshots,
              exitMonitorEnabled: _globalOnlyExitMonitorEnabled,
              stopLossPct: _globalOnlyStopLossPct,
              stopLossSpotProximityPct: _globalOnlyStopLossSpotProximityPct,
              earlyTakeProfitEnabled: _globalOnlyEarlyTpEn,
              earlyTakeProfitPrice: _globalOnlyEarlyTpPrice,
              earlyTakeProfitMinMinutesLeft: _globalOnlyEarlyTpMinLeft,
              earlyTakeProfitMaxSpotDistancePct: _globalOnlyEarlyTpMaxSpot,
              earlyCutLossEnabled: _globalOnlyEarlyClEn,
              earlyCutLossPrice: _globalOnlyEarlyClPrice,
              earlyCutLossMinMinutesLeft: _globalOnlyEarlyClMinLeft,
              spotMovePushEnabled: _globalOnlySpotMovePushEnabled,
              spotMovePushMinMovePctByPrefix:
                _globalOnlySpotMovePushMinMovePctByPrefix,
              spotMovePushWatchPrefixes: _globalOnlySpotMovePushWatchPrefixes,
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
        if (key === "spotMovePushWatchPrefixes") {
          return !cryptoPrefixesEqual(
            value as unknown as string[],
            savedValues.spotMovePushWatchPrefixes,
          );
        }
        if (key === "spotMovePushMinMovePctByPrefix") {
          return !spotMoveMinMovePctByPrefixEqual(
            value as unknown as Record<string, number>,
            savedValues.spotMovePushMinMovePctByPrefix,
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
  }, [editingScope, local, savedValues, sendCommand]);

  const handleLockPress = useCallback(() => {
    if (locked) {
      setLocked(false);
      return;
    }
    if (hasChanges) {
      handleRevert();
    } else {
      setLocked(true);
    }
    setEditingScope("global");
  }, [locked, hasChanges, handleRevert]);

  const update = useCallback(
    (key: keyof ControlsFormState) => (v: number) => {
      setUserEdited(true);
      setLocal((prev) => ({ ...prev, [key]: v }));
    },
    [],
  );

  const selectMarketScope = useCallback((scope: DashboardScope) => {
    setEditingScope(scope);
    setUserEdited(false);
  }, []);

  return {
    isLoading,
    editingScope,
    setEditingScope,
    locked,
    setLocked,
    sectionsOpen,
    toggleSection,
    local,
    setLocal,
    userEdited,
    setUserEdited,
    scopedCfg,
    savedValues,
    isGlobalScope,
    cashLimitsDirty,
    positionLimitsDirty,
    timeWindowsDirty,
    disabledHoursDirty,
    strictHoursConfigDirty,
    impliedAskSectionDirty,
    entryGuardsDirty,
    highEdgeDeferSectionDirty,
    rsiExhaustionGateSectionDirty,
    positionSizingSectionDirty,
    topUpSectionDirty,
    scanMarketsDirty,
    lossStreakDirty,
    aiModelDirty,
    notificationsSectionDirty,
    stopLossSectionDirty,
    positionRulesSectionDirty,
    hasChanges,
    handleSave,
    handleRevert,
    handleLockPress,
    update,
    selectMarketScope,
  };
}
