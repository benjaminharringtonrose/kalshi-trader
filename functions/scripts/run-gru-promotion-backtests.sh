#!/usr/bin/env bash
# Standard promotion backtest trio (see docs/AI_GRU_RUN_LOG.md).
# Usage: cd functions && ./scripts/run-gru-promotion-backtests.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Backtest @ threshold=0.68 (run-log convention) ==" >&2
GRU_BACKTEST_SLICE_KEY=full@0.68 npm run backtest -- --threshold=0.68

echo "== Backtest @ env confidenceThreshold (default 0.78) ==" >&2
GRU_BACKTEST_SLICE_KEY=full@0.78 npm run backtest

echo "== Backtest OOS tail @ threshold=0.68 ==" >&2
GRU_BACKTEST_SLICE_KEY=oos@0.68 npm run backtest -- --oos --threshold=0.68

echo "== Archives: src/gru/reports/backtesting/<M-D-YYYY>/<modelVersion>.json (slices: full@0.68, full@0.78, oos@0.68) ==" >&2
