#!/usr/bin/env bash
# Baseline-aligned GRU train + Firestore backtest.
# Edit the exports below, then run from anywhere:
#   ./functions/scripts/run-gru-train-and-backtest.sh
#
# After offline spot-entry backfill (`npm run backfill:spot-entry`), re-run this
# script so training refits calibration temperature on the updated feature rows
# and backtest reflects full-history sequences. Compare FP / TP-FP vs baseline
# before keeping a new `--save` promotion (see docs/AI_GRU_RUN_LOG.md).
#
# Optional: BACKTEST_SWEEP=1 runs a threshold grid on the promoted model.
# Optional: TRAIN_RANDOM=1 TRAIN_ITERATIONS=10 then ./scripts/eval-gru-seed-sweep.sh
#   (backtest each saved seed @ threshold; promotes best TP with FP cap).
#
# Current baseline: `2026-05-31-dbe5983e` — see docs/AI_GRU_RUN_LOG.md
set -euo pipefail
cd "$(dirname "$0")/.."

# --- train:gru CLI (not env vars) ---
TRAIN_ITERATIONS="${TRAIN_ITERATIONS:-1}"
TRAIN_SAVE="${TRAIN_SAVE:-1}"       # 1 = pass --save (promote to Storage / bot/aiModel)
TRAIN_RANDOM="${TRAIN_RANDOM:-0}"   # 1 = pass --random (different seed per iteration)
BACKTEST_SWEEP="${BACKTEST_SWEEP:-0}" # 1 = npm run backtest -- --sweep after main backtest

# =============================================================================
# Training data
# =============================================================================
export AI_TRAINING_SYNTHETIC_JSONL="${AI_TRAINING_SYNTHETIC_JSONL:-none}"
# Cap synthetic rows (first N lines in JSONL). Leave unset for no cap.
# export AI_TRAINING_SYNTHETIC_MAX_ROWS=18700

# =============================================================================
# Model architecture
# =============================================================================
export AI_MODEL_SEQUENCE_LENGTH="${AI_MODEL_SEQUENCE_LENGTH:-64}"
export AI_MODEL_GRU_UNITS="${AI_MODEL_GRU_UNITS:-32}"
export AI_MODEL_DENSE_UNITS="${AI_MODEL_DENSE_UNITS:-24}"
export AI_MODEL_DENSE_UNITS_2="${AI_MODEL_DENSE_UNITS_2:-8}"
export AI_MODEL_DROPOUT_RATE="${AI_MODEL_DROPOUT_RATE:-0.2}"
export AI_MODEL_USE_LAYER_NORM="${AI_MODEL_USE_LAYER_NORM:-true}"
export AI_MODEL_TWO_HEAD_ENABLED="${AI_MODEL_TWO_HEAD_ENABLED:-false}"

# =============================================================================
# Training loop
# =============================================================================
export AI_MODEL_EPOCHS="${AI_MODEL_EPOCHS:-30}"
export AI_MODEL_BATCH_SIZE="${AI_MODEL_BATCH_SIZE:-64}"
export AI_MODEL_LEARNING_RATE="${AI_MODEL_LEARNING_RATE:-0.0012}"
export AI_MODEL_VALIDATION_SPLIT="${AI_MODEL_VALIDATION_SPLIT:-0.25}"
export AI_MODEL_MIN_SETTLED_TRADES="${AI_MODEL_MIN_SETTLED_TRADES:-400}"

# =============================================================================
# Class imbalance & loss
# =============================================================================
export AI_MODEL_AUTO_CLASS_WEIGHT="${AI_MODEL_AUTO_CLASS_WEIGHT:-true}"
export AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER="${AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER:-1}"
export AI_MODEL_FOCAL_GAMMA="${AI_MODEL_FOCAL_GAMMA:-1.5}"
export AI_MODEL_FOCAL_ALPHA="${AI_MODEL_FOCAL_ALPHA:-0.15}"
export AI_MODEL_BALANCED_MINIBATCHES="${AI_MODEL_BALANCED_MINIBATCHES:-false}"
export AI_MODEL_LABEL_DEADZONE_PNL="${AI_MODEL_LABEL_DEADZONE_PNL:-0}"
# Train only on sequences whose label trade was in-band at entry (replays latest model for p).
export AI_MODEL_TRAIN_IN_BAND_ONLY="${AI_MODEL_TRAIN_IN_BAND_ONLY:-false}"
# settlement_pnl (default) | block_entry — gate-focused labels (see gru-labels.ts).
export AI_MODEL_LABEL_MODE="${AI_MODEL_LABEL_MODE:-settlement_pnl}"

# Checkpoint selection (per-epoch val scores)
export AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT="${AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT:-3}"
export AI_MODEL_OBJECTIVE_CHECKPOINT_EVERY_N_EPOCHS="${AI_MODEL_OBJECTIVE_CHECKPOINT_EVERY_N_EPOCHS:-1}"
export AI_MODEL_PROMOTION_HOLDOUT_CHECKPOINT="${AI_MODEL_PROMOTION_HOLDOUT_CHECKPOINT:-true}"
export AI_MODEL_PROMOTION_HOLDOUT_THRESHOLD="${AI_MODEL_PROMOTION_HOLDOUT_THRESHOLD:-0.68}"
export AI_MODEL_PROMOTION_HOLDOUT_MAX_FP="${AI_MODEL_PROMOTION_HOLDOUT_MAX_FP:-35}"

# =============================================================================
# Calibration & post-train metrics (also used by backtest threshold)
# =============================================================================
export AI_MODEL_CALIBRATION_ENABLED="${AI_MODEL_CALIBRATION_ENABLED:-true}"
export AI_MODEL_CONFIDENCE_THRESHOLD="${AI_MODEL_CONFIDENCE_THRESHOLD:-0.78}"
export AI_MODEL_CONFIDENCE_LOWER_BOUND="${AI_MODEL_CONFIDENCE_LOWER_BOUND:-0.45}"
export AI_MODEL_CONFIDENCE_UPPER_BOUND="${AI_MODEL_CONFIDENCE_UPPER_BOUND:-0.95}"

# =============================================================================
# Feature toggles (must match between train and backtest)
# =============================================================================
export AI_MODEL_DISABLE_FEATURE_GROUPS="${AI_MODEL_DISABLE_FEATURE_GROUPS:-strategy,time,topup}"
export AI_MODEL_DISABLE_FEATURES="${AI_MODEL_DISABLE_FEATURES:-edgePct}"

# =============================================================================
# Live gate (stored in config; not required for train/backtest scripts)
# =============================================================================
export AI_MODEL_ENABLED="${AI_MODEL_ENABLED:-true}"
export AI_MODEL_BLOCK_IN_BAND_LOSSES="${AI_MODEL_BLOCK_IN_BAND_LOSSES:-false}"
export AI_MODEL_SHADOW_GATE_LOGGING="${AI_MODEL_SHADOW_GATE_LOGGING:-true}"
export AI_MODEL_DECISION_MULTIPLIER="${AI_MODEL_DECISION_MULTIPLIER:-1}"

# =============================================================================
# Scheduled training (ignored by this script; set for deploy / .env parity)
# =============================================================================
export AI_MODEL_SCHEDULED_TRAINING_ENABLED="${AI_MODEL_SCHEDULED_TRAINING_ENABLED:-true}"
export AI_MODEL_SCHEDULE_CRON="${AI_MODEL_SCHEDULE_CRON:-0 */6 * * *}"

# --- Build train:gru args ---
train_args=(--i="${TRAIN_ITERATIONS}")
if [[ "${TRAIN_SAVE}" == "1" ]]; then
  train_args+=(--save)
fi
if [[ "${TRAIN_RANDOM}" == "1" ]]; then
  train_args+=(--random)
fi

echo "== GRU train (baseline env) ==" >&2
echo "  AI_TRAINING_SYNTHETIC_JSONL=${AI_TRAINING_SYNTHETIC_JSONL}" >&2
echo "  AI_MODEL_SEQUENCE_LENGTH=${AI_MODEL_SEQUENCE_LENGTH} GRU=${AI_MODEL_GRU_UNITS} dense=${AI_MODEL_DENSE_UNITS} dropout=${AI_MODEL_DROPOUT_RATE}" >&2
echo "  focal gamma=${AI_MODEL_FOCAL_GAMMA} alpha=${AI_MODEL_FOCAL_ALPHA} fp_weight=${AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT}" >&2
echo "  train:gru ${train_args[*]:-<default>}" >&2

npm run train:gru -- "${train_args[@]}"

echo "== GRU promotion backtests (0.68 / env default / OOS@0.68) ==" >&2
./scripts/run-gru-promotion-backtests.sh

if [[ "${BACKTEST_SWEEP}" == "1" ]]; then
  echo "== GRU threshold sweep (in-band, calibrated p) ==" >&2
  npm run backtest -- --sweep
fi
