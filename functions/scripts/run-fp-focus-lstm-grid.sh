#!/usr/bin/env bash
# FP-focused LSTM grid: class-weight multiplier × focal alpha (plan Phase 1).
# Run from functions/: logs each variant label to stderr, then `npm run train:lstm`.
#
# Usage:
#   cd functions && bash scripts/run-fp-focus-lstm-grid.sh
#   cd functions && bash scripts/run-fp-focus-lstm-grid.sh 1.2 0.15   # single combo
#
# Override threshold for checkpoint objective (should match backtest):
#   AI_MODEL_CONFIDENCE_THRESHOLD=0.68 bash scripts/run-fp-focus-lstm-grid.sh
set -euo pipefail
cd "$(dirname "$0")/.."

run_one() {
  local w="$1"
  local a="$2"
  echo "========================================" >&2
  echo "FP-focus LSTM: AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER=$w AI_MODEL_FOCAL_ALPHA=$a" >&2
  echo "========================================" >&2
  env \
    AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER="$w" \
    AI_MODEL_FOCAL_ALPHA="$a" \
    npm run train:lstm
}

if [[ $# -eq 2 ]]; then
  run_one "$1" "$2"
  exit 0
fi

for w in 1.2 1.35 1.5; do
  for a in 0.15 0.2 0.25; do
    run_one "$w" "$a"
  done
done
