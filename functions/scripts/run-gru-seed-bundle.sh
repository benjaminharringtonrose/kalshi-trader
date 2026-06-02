#!/usr/bin/env bash
# Train N random seeds, then eval each @ threshold with FP cap (Phase A seed bundle).
# Usage (from functions/):
#   ./scripts/run-gru-seed-bundle.sh
#   TRAIN_ITERATIONS=5 THRESHOLD=0.68 MAX_FP=45 ./scripts/run-gru-seed-bundle.sh
set -euo pipefail
cd "$(dirname "$0")/.."

TRAIN_ITERATIONS="${TRAIN_ITERATIONS:-10}"
THRESHOLD="${THRESHOLD:-0.68}"
MAX_FP="${MAX_FP:-45}"
TRAIN_SAVE="${TRAIN_SAVE:-1}"

export TRAIN_RANDOM=1
export TRAIN_ITERATIONS="${TRAIN_ITERATIONS}"
export TRAIN_SAVE="${TRAIN_SAVE}"
export BACKTEST_SWEEP=0

echo "== Seed bundle: ${TRAIN_ITERATIONS} trains (random seeds), save=${TRAIN_SAVE} ==" >&2
./scripts/run-gru-train-and-backtest.sh

echo "== Eval all runs in latest-saved-model-metrics.json @ ${THRESHOLD} (max_fp=${MAX_FP}) ==" >&2
./scripts/eval-gru-seed-sweep.sh latest-saved-model-metrics.json "${THRESHOLD}" "${MAX_FP}"

echo "== Promotion backtest trio on winner ==" >&2
./scripts/run-gru-promotion-backtests.sh
