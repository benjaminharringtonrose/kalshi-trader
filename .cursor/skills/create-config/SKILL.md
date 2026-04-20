---
name: create-config
description: >-
  Adds a new tunable setting to the Kalshi trader dashboard and wires it through
  Firebase `update_config`, Cloud Functions config overrides, and runtime usage.
  Covers global vs per-market scope, env defaults, Firestore `bot/config` mirror,
  and when extra `PersistedState` or engine logic is required. Use when adding or
  changing dashboard controls, RuntimeConfig fields, risk/signal/exit parameters,
  or when the user mentions create-config, new config knob, or wiring backend to UI.
---

# create-config (Kalshi trader)

## When this applies

Use this skill for **dashboard-editable overrides** that flow: **ControlsDashboard → `update_config` → `saveConfigOverrides` / `saveConfigOverridesForMarket` → `applyRiskOverrides` → live `config` → optional `writeStatusDocs` mirror to `bot/config`**.

If the feature needs **timestamps, timers, or “remember until next cycle”** (e.g. “auto-resume after X hours from loss-streak pause”), you usually need **`PersistedState` in `bot/state`**, plus logic in **`functions/src/bot/trading-engine.ts`** / **`commandHandler`**—not config alone.

---

## 1. Classify the knob

| Kind | Where it lives in code | Per-market? |
|------|------------------------|-------------|
| **Risk / bot-wide limits** | `config.risk.*` in `functions/src/config/index.ts` | Often **global only** (like loss-streak fields). Per-market updates must **omit** these keys (see §5). |
| **Signal / entry filters** | `config.signal.*` | Some per-market via overrides. |
| **Momentum / strategy** | `config.momentum.*` | Often per-market-capable. |
| **Exit monitor** | `config.exit.*` | Mixed; check existing patterns. |
| **Markets list** | `config.markets.*` (e.g. crypto prefixes) | Usually global. |

**Naming:** Use **camelCase** identical everywhere: `lossStreakResumeAfterHours`, `shortTermMaxCloseHours`, etc.

---

## 2. Backend checklist (order matters)

### A. `functions/src/config/index.ts`

1. Add the field to the in-memory **`Config`** type (`risk` / `signal` / `momentum` / `exit` / …).
2. **Default from env** in the object built from `process.env` (add **`functions/.env.example`** key if operators set it).
3. In **`applyRiskOverrides(overrides: RiskOverrides)`**, merge `overrides.yourField` into `_config` with validation (`Math.max`, clamps, etc.)—copy style from neighboring keys.

### B. `functions/src/types/risk-overrides.ts` (and **`persistence/firestore-persistence`** if re-exports need updating)

- Extend **`RiskOverrides`** with the new optional property if the dashboard may send it.

### C. `functions/src/types/` (usually `bot.ts` for **`RuntimeConfig`**)

- If **`RuntimeConfig`** (or equivalent client-facing shape) should include it for typing elsewhere, add the optional field (barrel: `functions/src/types/index.ts`).

### D. `functions/src/bot/trading-engine.ts` — `writeStatusDocs`

- Add **`yourField: config.risk.yourField`** (or the right subtree) to the **`runtimeConfig`** object inside `writeStatusDocs` so Firestore **`bot/config`** stays in sync for the UI listener (`useFirestoreSync`).

### E. Consume the value

- Read **`config.risk.yourField`** (etc.) wherever the behavior runs (engine, `risk.ts`, `loss-streak-pause.ts`, …).

### F. `functions/src/index.ts` — `update_config` + per-market

- **Global scope:** no change beyond overrides flowing through.
- **Per-market scope:** any **global-only** field must be listed in the **destructuring omit** block (the block that starts with `maxOpenPositions: _ignoredMaxOpenPositions`, …) so those keys are **not** written under `configOverridesByMarket/{market}`. **Add your field there** if it must never be stored per-market.

---

## 3. App checklist

### A. `app/lib/types.ts`

- Add optional field on **`RuntimeConfig`** (same name and type as in `writeStatusDocs`).

### B. `app/store/commandsApi.ts`

- Add the key to **`CommandPayload.overrides`** (typed partial) so `update_config` payloads type-check.

### C. `app/components/ControlsDashboard.tsx` (largest step)

Mirror existing patterns (see **loss-streak** as reference):

1. **`ControlDef.key` union** — for numeric sliders, add `yourField` to the `key` union near other `ControlDef` keys.
2. **`RISK_CONTROLS` / relevant `*_CONTROLS` array** — add a row (`label`, `min`, `max`, `step`, `prefix`/`suffix`).
3. **`LocalState`-style object** — defaults in initial `useState` / `useMemo` for `local` (search `lossStreakPauseEnabled` for the pattern).
4. **Hydrate from Firestore** — when building `local` from `scopedCfg`, set `local.yourField = scopedCfg.yourField ?? default`.
5. **Dirty detection** — extend the relevant `*Dirty` boolean (e.g. `lossStreakDirty`) so Save enables when this field changes.
6. **`buildSavePayload` / save handler** — include `yourField` in the object sent with `sendCommand({ command: "update_config", overrides: payload, marketScope })`. For **global-only** fields, ensure they are **stripped** when `editingScope !== "global"` (see `_globalOnlyLossStreak*` destructuring in the save path).
7. **`handleRevert`** — reset `yourField` from `scopedCfg`.
8. **UI** — toggle or sliders inside the right collapsible section; disable when `locked` as siblings.

If the control is **boolean-only**, follow **`lossStreakPauseEnabled`** (toggle), not `RISK_CONTROLS`.

---

## 4. Config vs state (important for “resume after X hours”)

| Need | Use |
|------|-----|
| Default / user-editable **threshold** (hours, dollars, booleans) | **Config** + checklist above. |
| **When** pause happened, **resume at** timestamp, or “already counted” guard | **`PersistedState`** in `functions/src/types/state.ts` (re-exported from `functions/src/types/index.ts`), **`persistence/firestore-persistence`** defaults, **`loadState`/`saveState`**, engine + optional **`commandHandler`** (e.g. clear on manual resume—see `lossStreakResumeAfterMs`). |

Example: **`lossStreakResumeAfterHours`** as a **config** knob defines policy; **auto-resume** still requires engine code that compares `Date.now()` to `state.pausedAt` / stored resume time and calls the same un-pause path as manual resume—**do not** only add a number to `RuntimeConfig` without that logic.

---

## 5. Global-only fields (loss-streak style)

These are **not** persisted per-market. The dashboard save path **removes** them from non-global payloads; **`index.ts`** strips them from per-market override objects. If you add another global-only risk flag, add it to **both** places and mirror **`lossStreak*`** references.

---

## 6. Verification

- [ ] Typecheck: `functions` and `app` (`tsc --noEmit`).
- [ ] Change value in dashboard (global scope) → confirm **`bot/config`** updates in Firestore and engine behavior reflects it on the next cycle (or after `applyRiskOverrides` if hot).
- [ ] If per-market UI exists: save on a market scope → confirm global-only keys did **not** land in `configOverridesByMarket`.

---

## 7. Quick reference — file roles

| File | Role |
|------|------|
| `functions/src/config/index.ts` | Source of truth for runtime `config`; env defaults; `applyRiskOverrides`. |
| `functions/src/types/risk-overrides.ts` | `RiskOverrides` type; **`persistence/firestore-persistence`** re-exports it for merge helpers. |
| `functions/src/persistence/firestore-persistence.ts` | Firestore load/save; merges overrides using `RiskOverrides`. |
| `functions/src/bot/trading-engine.ts` | `writeStatusDocs` → **`bot/config`** snapshot for UI. |
| `functions/src/index.ts` | `update_config`; per-market global-key strip list. |
| `app/lib/types.ts` | `RuntimeConfig` for Redux / components. |
| `app/store/commandsApi.ts` | Typed `overrides` for callable. |
| `app/components/ControlsDashboard.tsx` | Forms, dirty state, save/revert. |

---

## 8. Example prompt (for the agent)

> “Using **create-config**, add **`lossStreakAutoResumeAfterHours`** (number, global-only): env default 0 = off, dashboard in Loss-streak section, persisted in overrides, mirrored to `bot/config`, and in `applyRiskOverrides`. Then implement **auto-resume**: when pause was triggered by loss-streak and `paused` is true, if `hoursSincePause >=` that config, clear pause and log—using **`PersistedState`** to store pause reason / timestamp if not already distinguishable.”

That splits **config wiring** (this skill’s checklist) from **state machine** (engine + `PersistedState`).
