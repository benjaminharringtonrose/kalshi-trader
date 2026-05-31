#!/usr/bin/env bash
# Standard promotion backtest trio (see docs/AI_GRU_RUN_LOG.md).
# Usage: cd functions && ./scripts/run-gru-promotion-backtests.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Backtest @ threshold=0.68 (run-log convention) ==" >&2
npm run backtest -- --threshold=0.68

echo "== Backtest @ env confidenceThreshold (default 0.78) ==" >&2
npm run backtest

echo "== Backtest OOS tail @ threshold=0.68 ==" >&2
npm run backtest -- --oos --threshold=0.68
