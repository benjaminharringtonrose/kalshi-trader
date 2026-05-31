#!/usr/bin/env bash
# Backtest every model in latest-saved-model-metrics.json (or path arg) at a fixed threshold.
# Usage (from functions/):
#   ./scripts/eval-gru-seed-sweep.sh [metrics.json] [threshold] [max_fp]
set -euo pipefail
cd "$(dirname "$0")/.."

METRICS_JSON="${1:-latest-saved-model-metrics.json}"
THRESHOLD="${2:-0.68}"
MAX_FP="${3:-35}"

if [[ ! -f "${METRICS_JSON}" ]]; then
  echo "Missing metrics file: ${METRICS_JSON}" >&2
  exit 1
fi

VERSIONS=()
while IFS= read -r line; do
  [[ -n "${line}" ]] && VERSIONS+=("${line}")
done < <(node -e "
const path = require('path');
const f = path.resolve(process.cwd(), process.argv[1]);
const j = require(f);
const rows = j.metricsSummary?.metricsByRun ?? j.metricsByRun ?? [];
for (const r of rows) {
  if (r.modelVersion) console.log(r.modelVersion);
}
" "${METRICS_JSON}")

if [[ ${#VERSIONS[@]} -eq 0 ]]; then
  echo "No modelVersion rows in ${METRICS_JSON}" >&2
  exit 1
fi

echo "Evaluating ${#VERSIONS[@]} models @ threshold=${THRESHOLD} (max_fp=${MAX_FP})" >&2
printf "modelVersion\ttp\tfp\tfn\tn\tprecision\trecall\tauc\n"

best_tp=-1
best_v=""
results_tsv="$(mktemp)"

for v in "${VERSIONS[@]}"; do
  npm run build >/dev/null 2>&1
  node lib/scripts/promote-gru-model-version.js "${v}" >/dev/null
  out="$(npm run backtest -- --threshold="${THRESHOLD}" 2>&1)" || true
  line="$(echo "${out}" | grep -E '^  TP  FP' | head -1 || true)"
  if [[ -z "${line}" ]]; then
    echo "${v}\tNA\tNA\tNA\tNA\tNA\tNA\tNA" | tee -a "${results_tsv}"
    continue
  fi
  tp="$(echo "${line}" | awk '{print $(NF-1)}')"
  fp="$(echo "${line}" | awk '{print $NF}')"
  fn_line="$(echo "${out}" | grep -E '^  FN  TN' | head -1 || true)"
  fn="$(echo "${fn_line}" | awk '{print $(NF-1)}')"
  tn="$(echo "${fn_line}" | awk '{print $NF}')"
  prec="$(echo "${out}" | grep 'precision (win)' | head -1 | awk '{print $3}')"
  rec="$(echo "${out}" | grep 'recall (win)' | head -1 | awk '{print $3}')"
  auc="$(echo "${out}" | grep 'auc:' | head -1 | awk '{print $2}')"
  printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "${v}" "${tp}" "${fp}" "${fn}" "${tn}" "${prec}" "${rec}" "${auc}"
  printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "${v}" "${tp}" "${fp}" "${fn}" "${tn}" "${prec}" "${rec}" "${auc}" >> "${results_tsv}"

  if [[ "${fp}" =~ ^[0-9]+$ ]] && [[ "${tp}" =~ ^[0-9]+$ ]]; then
    if (( fp <= MAX_FP && tp > best_tp )); then
      best_tp="${tp}"
      best_v="${v}"
    fi
  fi
done

echo "" >&2
echo "Results (eligible: FP <= ${MAX_FP}, maximize TP):" >&2
sort -t$'\t' -k2 -nr "${results_tsv}" | column -t -s$'\t' >&2 || cat "${results_tsv}" >&2

if [[ -n "${best_v}" ]]; then
  echo "" >&2
  echo "Winner: ${best_v} (TP=${best_tp} @ ${THRESHOLD}, FP<=${MAX_FP})" >&2
  node lib/scripts/promote-gru-model-version.js "${best_v}"
  echo "Promoted ${best_v} to latest." >&2
  echo "" >&2
  echo "Threshold sweep on winner:" >&2
  npm run backtest -- --sweep
else
  echo "No model met FP <= ${MAX_FP}. Try higher threshold or more seeds." >&2
  exit 1
fi

rm -f "${results_tsv}"
