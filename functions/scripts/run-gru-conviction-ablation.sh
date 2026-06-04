#!/usr/bin/env bash
# Compare GRU metrics with vs without the `conviction` feature group (trend leg
# strengths + fee/notional). Baseline disable list must match
# `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS` in gru-features.ts so only `conviction` toggles.
set -euo pipefail
cd "$(dirname "$0")/.."
BASELINE_DISABLED="strategy,topup"

extract_averages() {
  local log="$1"
  node -e "
const fs = require('fs');
const t = fs.readFileSync('$log', 'utf8');
const marker = 'GRU training complete';
const mi = t.indexOf(marker);
if (mi < 0) process.exit(2);
const sub = t.slice(mi);
const start = sub.indexOf('{');
const end = sub.lastIndexOf('}');
const o = JSON.parse(sub.slice(start, end + 1));
console.log(JSON.stringify(o.averages, null, 0));
"
}

echo "=== Conviction ablation: WITH (conviction group enabled) ===" >&2
LOG_WITH="$(mktemp)"
env AI_MODEL_DISABLE_FEATURE_GROUPS="$BASELINE_DISABLED" npm run train:gru >"$LOG_WITH" 2>&1
WITH_JSON="$(extract_averages "$LOG_WITH")"
rm -f "$LOG_WITH"

echo "=== Conviction ablation: WITHOUT (add conviction to disabled list) ===" >&2
LOG_WITHOUT="$(mktemp)"
env AI_MODEL_DISABLE_FEATURE_GROUPS="$BASELINE_DISABLED,conviction" npm run train:gru >"$LOG_WITHOUT" 2>&1
WITHOUT_JSON="$(extract_averages "$LOG_WITHOUT")"
rm -f "$LOG_WITHOUT"

node -e "
const withJ = JSON.parse(process.argv[1]);
const withoutJ = JSON.parse(process.argv[2]);
function metric(obj, keys) {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}
const rows = [
  ['valAuc', ['valAuc']],
  ['valLoss', ['valLoss']],
  ['valBrier', ['valBrier']],
  ['valAccuracy', ['valAccuracy']],
  ['valPrAucLoss', ['valPrAucLoss']],
  ['valFpFnWeightedLoss', ['valFpFnWeightedLoss', 'valFnPnlWeightedLoss', 'valFnPnlWeightedCost']],
];
console.log('');
console.log('| Metric | With conviction | Without conviction |');
console.log('|--------|-----------------|---------------------|');
for (const [label, keys] of rows) {
  const a = metric(withJ, keys);
  const b = metric(withoutJ, keys);
  console.log('| ' + label + ' | ' + a + ' | ' + b + ' |');
}
console.log('');
" "$WITH_JSON" "$WITHOUT_JSON"
