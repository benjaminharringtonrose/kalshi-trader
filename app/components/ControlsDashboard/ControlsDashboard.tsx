import React, { FC, memo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import HapticPressable from "../HapticPressable/HapticPressable";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useSelector } from "react-redux";
import { selectBotConfig } from "../../store/selectors";
import {
  useControlsDashboard,
  DASHBOARD_SCOPE_OPTIONS,
} from "../../hooks/useControlsDashboard";
import {
  SCAN_MARKET_ROWS,
  DEFAULT_SPOT_MOVE_MIN_MOVE_PCT,
  normalizeCryptoPrefixes,
} from "../../utils/scanMarkets";
import { theme } from "../../utils/theme";
import { normalizeEntryHoursEt, formatEtHourLabel } from "./utils";
import ControlRow from "./ControlRow";
import SectionFoldHeader from "./SectionFoldHeader";
import {
  C_ACCENT,
  C_ACCENT_DIM,
  C_ACCENT_MUTED,
  C_BORDER,
  C_BORDER_STRONG,
  C_OVERLAY,
  C_SURFACE,
  C_SURFACE_ELEVATED,
  C_TRACK,
  CASH_LIMIT_KEYS,
  POSITION_LIMIT_KEYS,
  TIME_WINDOW_KEYS,
  ENTRY_GUARD_KEYS,
  ENTRY_PRICE_KEYS,
  POSITION_SIZING_SLIDER_KEYS,
  POSITION_SIZING_MODE_OPTIONS,
  LOSS_STREAK_SLIDER_KEYS,
  RISK_CONTROL_MAP,
  ET_HOUR_OPTIONS,
  HIGH_EDGE_DEFER_CONTROLS,
  RSI_EXHAUSTION_GATE_CONTROLS,
  EARLY_TP_CONTROLS,
  STOP_LOSS_CONTROLS,
  TOP_UP_CONTROLS,
  EARLY_CL_CONTROLS,
  NOTIFICATIONS_MIN_MOVE_DEF,
} from "./constants";

const ControlsDashboard: FC = () => {
  const { width: viewportWidth } = useWindowDimensions();
  const useMobileHeaderLayout = viewportWidth <= 430;
  const cfg = useSelector(selectBotConfig);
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
    rsiExhaustionGateSectionDirty,
    positionSizingSectionDirty,
    topUpSectionDirty,
    scanMarketsDirty,
    notificationsSectionDirty,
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
                  style={[
                    styles.lockLabel,
                    !locked && styles.lockLabelUnlocked,
                  ]}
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
                15m markets: entry timing only. Scanner horizon is fixed
                (short-term close window).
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
                  Toggled ET hours are blocked by default. Enable strict mode to
                  allow entries in those hours but require a stricter min strike
                  distance.
                </Text>
                <View style={styles.sectionToggleRow}>
                  <View style={styles.sectionTitleWithBadge}>
                    <View style={styles.toggleTitleCol}>
                      <Text style={styles.sectionHeaderInline}>
                        Enable strict mode for toggled hours
                      </Text>
                      <Text style={styles.toggleRowSublabel}>
                        Off: toggled hours are fully disabled. On: toggled hours
                        can trade if strict strike distance is met.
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
                    const saved = savedValues.disabledEntryHoursEt.includes(h);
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
                              ? prev.disabledEntryHoursEt.filter((x) => x !== h)
                              : [...prev.disabledEntryHoursEt, h];
                            return {
                              ...prev,
                              disabledEntryHoursEt: normalizeEntryHoursEt(next),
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
                <View style={styles.sectionToggleRow}>
                  <View style={styles.sectionTitleWithBadge}>
                    <View style={styles.toggleTitleCol}>
                      <Text style={styles.sectionHeaderInline}>
                        Dual-leg edge pick
                      </Text>
                      <Text style={styles.toggleRowSublabel}>
                        Main path only: score YES and NO, enter the side with
                        highest edge among legs that pass gates. Opening snipe
                        unchanged.
                      </Text>
                    </View>
                  </View>
                  <View style={styles.sectionToggleRight}>
                    {local.dualLegEdgeSelectionEnabled !==
                      savedValues.dualLegEdgeSelectionEnabled && (
                      <View style={styles.dirtyDot} />
                    )}
                    <HapticPressable
                      style={[
                        styles.toggleTrack,
                        styles.toggleTrackSmall,
                        local.dualLegEdgeSelectionEnabled &&
                          styles.toggleTrackOn,
                        locked && { opacity: 0.45 },
                      ]}
                      onPress={() => {
                        if (locked) return;
                        setUserEdited(true);
                        setLocal((prev) => ({
                          ...prev,
                          dualLegEdgeSelectionEnabled:
                            !prev.dualLegEdgeSelectionEnabled,
                        }));
                      }}
                      disabled={locked}
                    >
                      <View
                        style={[
                          styles.toggleThumb,
                          styles.toggleThumbSmall,
                          local.dualLegEdgeSelectionEnabled &&
                            styles.toggleThumbSmallOn,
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
                      disabled={locked}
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
                Min/max entry implied ask and cheap-entry band tune directional
                entries (per scope: global or asset prefix).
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

        {!isGlobalScope && (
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
                Per-asset only. Min edge still gates entries. Edge mode scales
                contracts from model edge above min; Trend+spread uses trend
                strength and inverse combined spread (when Max Spread is 0,
                Spread ref normalizes spread for sizing).
              </Text>
              <View style={styles.scopeRow}>
                {POSITION_SIZING_MODE_OPTIONS.map(({ mode, label }) => {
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
                const trendSpread = local.positionSizingMode === "trend_spread";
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
        )}

        {isGlobalScope && (
          <View style={styles.groupCard}>
            <View style={styles.scanMarketsFoldRow}>
              <View style={styles.scanMarketsFoldTitle}>
                <SectionFoldHeader
                  title="RSI EXHAUSTION GATE"
                  expanded={sectionsOpen.rsiExhaustionGate}
                  onToggle={() => toggleSection("rsiExhaustionGate")}
                />
              </View>
              {sectionsOpen.rsiExhaustionGate &&
                rsiExhaustionGateSectionDirty && (
                  <View style={styles.dirtyDot} />
                )}
            </View>
            {sectionsOpen.rsiExhaustionGate && (
              <>
                <Text style={styles.scanMarketsHint}>
                  When enabled, blocks YES entries when Coinbase RSI is above
                  the cap (78 env default on non-15m; use the 15m YES cap below
                  on 15m crypto). Blocks NO when RSI is below 100 − cap. Off by
                  default so bull-market momentum is not filtered out.
                </Text>
                <View style={styles.sectionToggleRow}>
                  <View style={styles.sectionTitleWithBadge}>
                    <View style={styles.toggleTitleCol}>
                      <Text style={styles.sectionHeaderInline}>
                        Enable RSI exhaustion gate
                      </Text>
                      <Text style={styles.toggleRowSublabel}>
                        Master switch for entry-path RSI blocks (tryFavorite +
                        main trend path).
                      </Text>
                    </View>
                  </View>
                  <View style={styles.sectionToggleRight}>
                    {local.rsiExhaustionGateEnabled !==
                      savedValues.rsiExhaustionGateEnabled && (
                      <View style={styles.dirtyDot} />
                    )}
                    <HapticPressable
                      style={[
                        styles.toggleTrack,
                        styles.toggleTrackSmall,
                        local.rsiExhaustionGateEnabled && styles.toggleTrackOn,
                        locked && { opacity: 0.45 },
                      ]}
                      onPress={() => {
                        if (locked) return;
                        setUserEdited(true);
                        setLocal((prev) => ({
                          ...prev,
                          rsiExhaustionGateEnabled:
                            !prev.rsiExhaustionGateEnabled,
                        }));
                      }}
                      disabled={locked}
                    >
                      <View
                        style={[
                          styles.toggleThumb,
                          styles.toggleThumbSmall,
                          local.rsiExhaustionGateEnabled &&
                            styles.toggleThumbSmallOn,
                        ]}
                      />
                    </HapticPressable>
                  </View>
                </View>
                {RSI_EXHAUSTION_GATE_CONTROLS.map((def) => (
                  <ControlRow
                    key={def.key}
                    def={def}
                    value={local[def.key]}
                    savedValue={savedValues[def.key]}
                    onChange={update(def.key)}
                    disabled={locked || !local.rsiExhaustionGateEnabled}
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

        {isGlobalScope && (
          <View style={styles.groupCard}>
            <View style={styles.scanMarketsFoldRow}>
              <View style={styles.scanMarketsFoldTitle}>
                <SectionFoldHeader
                  title="NOTIFICATIONS"
                  expanded={sectionsOpen.notifications}
                  onToggle={() => toggleSection("notifications")}
                />
              </View>
              {sectionsOpen.notifications && notificationsSectionDirty && (
                <View style={styles.dirtyDot} />
              )}
            </View>
            {sectionsOpen.notifications && (
              <>
                <Text style={styles.scanMarketsHint}>
                  Expo push alerts when Coinbase spot moves sharply over a short
                  window. Trade-taken pushes are always on when devices are
                  registered.
                </Text>
                <View style={styles.sectionToggleRow}>
                  <View style={styles.sectionTitleWithBadge}>
                    <View style={styles.toggleTitleCol}>
                      <Text style={styles.sectionHeaderInline}>
                        Spot move push alerts
                      </Text>
                      <Text style={styles.toggleRowSublabel}>
                        Sends at most one push per watched asset per cooldown
                        window.
                      </Text>
                    </View>
                  </View>
                  <View style={styles.sectionToggleRight}>
                    {local.spotMovePushEnabled !==
                      savedValues.spotMovePushEnabled && (
                      <View style={styles.dirtyDot} />
                    )}
                    <HapticPressable
                      style={[
                        styles.toggleTrack,
                        styles.toggleTrackSmall,
                        local.spotMovePushEnabled && styles.toggleTrackOn,
                        locked && { opacity: 0.45 },
                      ]}
                      onPress={() => {
                        if (locked) return;
                        setUserEdited(true);
                        setLocal((prev) => ({
                          ...prev,
                          spotMovePushEnabled: !prev.spotMovePushEnabled,
                        }));
                      }}
                      disabled={locked}
                    >
                      <View
                        style={[
                          styles.toggleThumb,
                          styles.toggleThumbSmall,
                          local.spotMovePushEnabled &&
                            styles.toggleThumbSmallOn,
                        ]}
                      />
                    </HapticPressable>
                  </View>
                </View>
                <Text style={[styles.scanMarketsHint, { marginTop: 8 }]}>
                  Choose assets and set a min move % for each. Uncheck to skip an
                  asset entirely.
                </Text>
                {SCAN_MARKET_ROWS.map(({ prefix, label }, idx) => {
                  const on = local.spotMovePushWatchPrefixes.includes(prefix);
                  const savedOn =
                    savedValues.spotMovePushWatchPrefixes.includes(prefix);
                  const minMoveValue =
                    local.spotMovePushMinMovePctByPrefix[prefix] ??
                    DEFAULT_SPOT_MOVE_MIN_MOVE_PCT;
                  const savedMinMoveValue =
                    savedValues.spotMovePushMinMovePctByPrefix[prefix] ??
                    DEFAULT_SPOT_MOVE_MIN_MOVE_PCT;
                  return (
                    <View
                      key={prefix}
                      style={[
                        styles.notificationAssetBlock,
                        idx === SCAN_MARKET_ROWS.length - 1 &&
                          styles.notificationAssetBlockLast,
                        (locked || !local.spotMovePushEnabled) && {
                          opacity: 0.45,
                        },
                      ]}
                    >
                      <View style={[styles.scanMarketRow, { borderBottomWidth: 0 }]}>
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
                            ]}
                            onPress={() => {
                              if (locked || !local.spotMovePushEnabled) return;
                              setUserEdited(true);
                              setLocal((prev) => {
                                const next = new Set(
                                  prev.spotMovePushWatchPrefixes,
                                );
                                if (next.has(prefix)) next.delete(prefix);
                                else next.add(prefix);
                                return {
                                  ...prev,
                                  spotMovePushWatchPrefixes:
                                    normalizeCryptoPrefixes(next),
                                };
                              });
                            }}
                            disabled={locked || !local.spotMovePushEnabled}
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
                      {on && (
                        <ControlRow
                          def={NOTIFICATIONS_MIN_MOVE_DEF}
                          value={minMoveValue}
                          savedValue={savedMinMoveValue}
                          onChange={(v) => {
                            setUserEdited(true);
                            setLocal((prev) => ({
                              ...prev,
                              spotMovePushMinMovePctByPrefix: {
                                ...prev.spotMovePushMinMovePctByPrefix,
                                [prefix]: v,
                              },
                            }));
                          }}
                          disabled={locked || !local.spotMovePushEnabled}
                        />
                      )}
                    </View>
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
                        When on, skips in-band entries the model labels as
                        loss. Predictions and the size multiplier below are
                        unchanged when this is off.
                      </Text>
                      <View style={styles.sectionToggleRow}>
                        <View style={styles.sectionTitleWithBadge}>
                          <View style={styles.toggleTitleCol}>
                            <Text style={styles.sectionHeaderInline}>
                              Block in-band predicted losses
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
                              local.aiModelBlockInBandLosses &&
                                styles.toggleTrackOn,
                              locked && { opacity: 0.45 },
                            ]}
                            onPress={() => {
                              if (locked) return;
                              setUserEdited(true);
                              setLocal((prev) => ({
                                ...prev,
                                aiModelBlockInBandLosses:
                                  !prev.aiModelBlockInBandLosses,
                              }));
                            }}
                            disabled={locked}
                          >
                            <View
                              style={[
                                styles.toggleThumb,
                                styles.toggleThumbSmall,
                                local.aiModelBlockInBandLosses &&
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
                      {LOSS_STREAK_SLIDER_KEYS.map((key) => {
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
                          disabled={locked || !local.earlyTakeProfitEnabled}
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
};

export default memo(ControlsDashboard);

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
  notificationAssetBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C_BORDER_STRONG,
  },
  notificationAssetBlockLast: {
    borderBottomWidth: 0,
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
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.warning,
    marginLeft: 6,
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
