---
name: toggle-feature
description: Toggle GRU AI features on/off in this repo for one-off runs or default behavior. Use when the user asks to enable/disable specific model features or feature groups before running train:gru.
---

# Toggle Feature

Use this skill to enable or disable AI model features in `functions/` so `npm run train:gru` runs with the intended feature set.

## Quick Modes

### 1) One-off toggle (no code edits)

Use env vars when you want a temporary run:

- Disable groups:
  - `AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,topup,time npm run train:gru -- --i=1`
- Disable individual features:
  - `AI_MODEL_DISABLE_FEATURES=edgePct npm run train:gru -- --i=1` (default already disables `edgePct`; set empty to enable it)
- Combine both:
  - `AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,topup,time AI_MODEL_DISABLE_FEATURES=edgePct npm run train:gru`

This does not change repo defaults.

### 2) Default toggle (affects plain `npm run train:gru`)

Edit defaults in:

- `functions/src/ml/gru-features.ts`

#### Toggle a group by default

Update `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS`:

- Add group id to disable by default.
- Remove group id to enable by default.

Current valid groups (see `ABLATION_GROUP_IDS` in `gru-features.ts`):

- `market`
- `strategy`
- `microstructure`
- `time`
- `topup`
- `conviction`
- `spotentry`
- `spotentry2`

#### Toggle one feature by default

Set a default in shell/CI that exports:

- `AI_MODEL_DISABLE_FEATURES=<comma-separated feature names>`

Or, if you need code-level default behavior, add a project env default pattern in your run command wrapper.

## Source of Truth

- Feature names: `AI_FEATURE_NAMES` in `functions/src/ml/gru-features.ts`
- Feature -> group mapping: `AI_FEATURE_GROUPS` in `functions/src/ml/gru-features.ts`
- Group parsing + defaults: same file (`getDisabledFeatureGroups`, `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS`)
- Individual feature parsing: same file (`getDisabledFeatures`)

## Safety Checklist

1. Confirm requested feature/group exists in `AI_FEATURE_NAMES` / `AI_FEATURE_GROUPS`.
2. If changing defaults, only touch the default toggle configuration (do not reorder `AI_FEATURE_NAMES` unless intentional).
3. Run verification:
   - `cd functions && ./node_modules/.bin/tsc --noEmit -p tsconfig.json`
   - `cd functions && npm run build`
4. If validating behavior, run:
   - `cd functions && npm run train:gru -- --i=1`
   - optionally run `npm run train:ablation` for impact checks.

## Response Format for Toggle Requests

When applying a toggle, report:

- mode: `one-off` or `default`
- changed setting(s)
- exact command(s) to run
- verification status (`tsc` / `build`)
