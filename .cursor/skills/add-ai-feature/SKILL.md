---
name: add-ai-feature
description: Add a new GRU AI feature in this repo end-to-end (feature list, ablation group toggle, trade/signal parity, tests, and validation). Use when the user asks to add, remove, rename, or tune AI model input features.
---

# Add AI Feature

Use this workflow to add a new model feature in `functions/src/gru/training/features.ts` safely.

## Goal

Ship one feature that is consistent across train + inference and can be toggled by ablation group.

## Steps

1. **Add feature name**
   - Update `AI_FEATURE_NAMES` with the new field.
   - Keep ordering stable; append unless there is a strong reason not to.

2. **Create a dedicated ablation group**
   - Add a new group id to `AblationGroup` and `ABLATION_GROUP_IDS`.
   - Gate the new feature with `groupEnabled("<group-id>")`.
   - Keep it out of `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS` unless user asks for default-off behavior.

3. **Compute feature in both pipelines**
   - Add matching logic to:
     - `buildTradeFeatureVector(...)`
     - `buildSignalFeatureVector(...)`
   - Ensure the feature uses equivalent inputs in both paths.
   - If data is missing, return a deterministic fallback (usually `0`).

4. **Keep train/inference schema parity**
   - Confirm both vectors still match `AI_FEATURE_NAMES.length`.
   - Avoid adding train-only columns.

5. **Add/adjust tests**
   - Update `functions/src/__tests__/gru-features.test.ts`.
   - Include at least:
     - vector length parity check still passing
     - ablation group toggle behavior (`enabled != 0`, `disabled == 0` when applicable)

6. **Run verification**
   - `cd functions && ./node_modules/.bin/tsc --noEmit -p tsconfig.json`
   - `cd functions && npm run build`
   - Fix failures before finishing.

## Notes

- Feature names are part of persisted model metadata; changing order can invalidate compatibility with older artifacts.
- Prefer introducing new names instead of mutating old feature semantics in place.
- If feature meaning changes, call out migration impact in the final response.
