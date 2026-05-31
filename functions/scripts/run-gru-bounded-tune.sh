#!/usr/bin/env bash
# Bounded hyperparameter grid (Phase E) — metrics-only, one train per knob.
# After the grid, confirm winners with a seed bundle:
#   TRAIN_ITERATIONS=10 ./scripts/run-gru-seed-bundle.sh
#
# Usage: cd functions && bash scripts/run-gru-bounded-tune.sh [out.jsonl]
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-${PWD}/.gru-bounded-tune-results.jsonl}"
: >"$OUT"

run_iter() {
  local id="$1"
  shift
  echo "---- bounded iter $id ----" >&2
  local log
  log="$(mktemp)"
  env "$@" npm run train:gru -- --i=1 >"$log" 2>&1 || {
    echo "iter $id failed" >&2
    cat "$log" >&2
    rm -f "$log"
    exit 1
  }
  node -e "
const fs = require('fs');
const t = fs.readFileSync('$log', 'utf8');
const marker = 'GRU training complete';
const mi = t.indexOf(marker);
if (mi < 0) { console.error('no complete marker'); process.exit(2); }
const sub = t.slice(mi);
const start = sub.indexOf('{');
const end = sub.lastIndexOf('}');
const o = JSON.parse(sub.slice(start, end + 1));
const a = o.averages;
console.log(JSON.stringify({
  id: '$id',
  env: process.env.ITER_ENV_DESC || '',
  valAuc: a.valAuc,
  valLoss: a.valLoss,
  valPrAucLoss: a.valPrAucLoss,
  valFpFnWeightedLoss: a.valFpFnWeightedLoss,
}));
" >>"$OUT"
  rm -f "$log"
}

# fp_weight × focal alpha × sequence length (bounded; see docs/AI_GRU_RUN_LOG.md)
export ITER_ENV_DESC='fp_weight=2'
run_iter fp2 AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=2

export ITER_ENV_DESC='fp_weight=3 (default)'
run_iter fp3 AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=3

export ITER_ENV_DESC='fp_weight=5'
run_iter fp5 AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=5

export ITER_ENV_DESC='focal_alpha=0.10'
run_iter fa10 AI_MODEL_FOCAL_ALPHA=0.10

export ITER_ENV_DESC='focal_alpha=0.15 (default)'
run_iter fa15 AI_MODEL_FOCAL_ALPHA=0.15

export ITER_ENV_DESC='focal_alpha=0.20'
run_iter fa20 AI_MODEL_FOCAL_ALPHA=0.20

export ITER_ENV_DESC='sequence_length=16'
run_iter seq16 AI_MODEL_SEQUENCE_LENGTH=16

export ITER_ENV_DESC='sequence_length=24'
run_iter seq24 AI_MODEL_SEQUENCE_LENGTH=24

export ITER_ENV_DESC='sequence_length=32 (default)'
run_iter seq32 AI_MODEL_SEQUENCE_LENGTH=32

export ITER_ENV_DESC='learning_rate=0.0008'
run_iter lr08 AI_MODEL_LEARNING_RATE=0.0008

export ITER_ENV_DESC='learning_rate=0.0012 (default)'
run_iter lr12 AI_MODEL_LEARNING_RATE=0.0012

export ITER_ENV_DESC='learning_rate=0.0015'
run_iter lr15 AI_MODEL_LEARNING_RATE=0.0015

echo "Wrote ${OUT}" >&2
echo "Next: pick top val rows, then TRAIN_ITERATIONS=10 ./scripts/run-gru-seed-bundle.sh" >&2
