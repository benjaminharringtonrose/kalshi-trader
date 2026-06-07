#!/usr/bin/env bash
# Head-to-head promotion backtests for multiple saved GRU versions.
# Usage (from functions/):
#   ./scripts/run-gru-model-ab-compare.sh 2026-05-31-dbe5983e 2026-05-31-2cebf7ad
# Optional env: RESTORE_WINNER=2026-05-31-2cebf7ad (promote after compare; default: last arg)
#
# Note: older models trained before feature-schema changes (spotentry2, targetmovez)
# are not apples-to-apples on the current backtest env — see docs/AI_GRU_RUN_LOG.md.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <modelVersion> [modelVersion...]" >&2
  exit 1
fi

RESTORE_WINNER="${RESTORE_WINNER:-${!#}}"
RESULTS="$(mktemp)"
trap 'rm -f "${RESULTS}"' EXIT

printf "modelVersion\tTP@0.68\tFP@0.68\trecall@0.68\tTP@0.78\tFP@0.78\tOOS_TP@0.68\tOOS_FP@0.68\n" | tee /dev/stderr

for v in "$@"; do
  npm run build >/dev/null 2>&1
  node lib/scripts/promote-gru-model-version.js "${v}" >/dev/null

  out068="$(GRU_BACKTEST_SLICE_KEY=full@0.68 npm run backtest -- --threshold=0.68 2>&1)" || true
  line068="$(echo "${out068}" | grep -E '^  TP  FP' | head -1 || true)"
  tp068="$(echo "${line068}" | awk '{print $(NF-1)}')"
  fp068="$(echo "${line068}" | awk '{print $NF}')"
  rec068="$(echo "${out068}" | grep 'recall (win)' | head -1 | awk '{print $3}')"

  out078="$(GRU_BACKTEST_SLICE_KEY=full@0.78 npm run backtest 2>&1)" || true
  line078="$(echo "${out078}" | grep -E '^  TP  FP' | head -1 || true)"
  tp078="$(echo "${line078}" | awk '{print $(NF-1)}')"
  fp078="$(echo "${line078}" | awk '{print $NF}')"

  outOos="$(GRU_BACKTEST_SLICE_KEY=oos@0.68 npm run backtest -- --oos --threshold=0.68 2>&1)" || true
  lineOos="$(echo "${outOos}" | grep -E '^  TP  FP' | head -1 || true)"
  tpOos="$(echo "${lineOos}" | awk '{print $(NF-1)}')"
  fpOos="$(echo "${lineOos}" | awk '{print $NF}')"

  printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
    "${v}" "${tp068}" "${fp068}" "${rec068}" "${tp078}" "${fp078}" "${tpOos}" "${fpOos}" \
    | tee -a "${RESULTS}"
  echo "  Wrote src/gru/reports/backtesting/*/${v}.json" >&2
done

echo "" >&2
echo "Restoring ${RESTORE_WINNER} as latest..." >&2
node lib/scripts/promote-gru-model-version.js "${RESTORE_WINNER}"

echo "" >&2
column -t -s$'\t' "${RESULTS}" >&2 || cat "${RESULTS}" >&2
