#!/usr/bin/env bash
# Run full-history then OOS-tail LSTM backtests at the same threshold (plan Phase 1).
#
# Usage:
#   cd functions && bash scripts/run-fp-focus-backtest-pair.sh
#   cd functions && bash scripts/run-fp-focus-backtest-pair.sh 0.70
set -euo pipefail
cd "$(dirname "$0")/.."
THRESH="${1:-0.68}"

echo "---- LSTM backtest full history (threshold=$THRESH) ----" >&2
npm run backtest -- --threshold="$THRESH"

echo "---- LSTM backtest OOS tail (threshold=$THRESH) ----" >&2
npm run backtest -- --oos --threshold="$THRESH"
