#!/usr/bin/env bash
# Compare LSTM metrics with vs without the `conviction` feature group (trend leg
# strengths + fee/notional). Baseline disable list must match
# `DEFAULT_AI_MODEL_DISABLE_FEATURE_GROUPS` in lstm-features.ts so only `conviction` toggles.
set -euo pipefail
cd "$(dirname "$0")/.."
BASELINE_DISABLED="strategy,time,topup"

extract_averages() {
  local log="$1"
  node -e "
const fs = require('fs');
const t = fs.readFileSync('$log', 'utf8');
const marker = 'LSTM training complete';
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
env AI_MODEL_DISABLE_FEATURE_GROUPS="$BASELINE_DISABLED" npm run train:lstm >"$LOG_WITH" 2>&1
WITH_JSON="$(extract_averages "$LOG_WITH")"
rm -f "$LOG_WITH"

echo "=== Conviction ablation: WITHOUT (add conviction to disabled list) ===" >&2
LOG_WITHOUT="$(mktemp)"
env AI_MODEL_DISABLE_FEATURE_GROUPS="$BASELINE_DISABLED,conviction" npm run train:lstm >"$LOG_WITHOUT" 2>&1
WITHOUT_JSON="$(extract_averages "$LOG_WITHOUT")"
rm -f "$LOG_WITHOUT"

node -e "
const withJ = JSON.parse(process.argv[1]);
const withoutJ = JSON.parse(process.argv[2]);
const keys = ['valAuc','valLoss','valBrier','valAccuracy','valPrAucLoss','valFnPnlWeightedCost'];
console.log('');
console.log('| Metric | With conviction | Without conviction |');
console.log('|--------|-----------------|---------------------|');
for (const k of keys) {
  const a = withJ[k];
  const b = withoutJ[k];
  console.log('| ' + k + ' | ' + a + ' | ' + b + ' |');
}
console.log('');
" "$WITH_JSON" "$WITHOUT_JSON"
