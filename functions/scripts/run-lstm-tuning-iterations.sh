#!/usr/bin/env bash
# Run 10 env-var experiments (metrics-only), append one JSON summary line per iteration.
# The /train skill: user supplies a baseline; the agent replaces the run_iter blocks below
# with hypotheses derived from that baseline, then runs this script.
# Each iteration uses --iterations=1 (single training pass per bundle, not the CLI default 5).
#
# Usage (from repo root or functions/):
#   cd functions && bash scripts/run-lstm-tuning-iterations.sh
#   cd functions && bash scripts/run-lstm-tuning-iterations.sh /path/to/out.jsonl
#
# Each line: { id, env, valAuc, valLoss, valBrier, valPrAucLoss }
# Parse the training summary after "LSTM training complete" from each `npm run train:lstm` log.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-${PWD}/.lstm-tuning-results.jsonl}"
: >"$OUT"

run_iter() {
  local id="$1"
  shift
  echo "---- iter $id ----" >&2
  local log
  log="$(mktemp)"
  # shellcheck disable=SC2048,SC2086
  env "$@" npm run train:lstm -- --iterations=1 >"$log" 2>&1 || {
    echo "iter $id failed" >&2
    cat "$log" >&2
    rm -f "$log"
    exit 1
  }
  node -e "
const fs = require('fs');
const t = fs.readFileSync('$log', 'utf8');
const marker = 'LSTM training complete';
const mi = t.indexOf(marker);
if (mi < 0) { console.error('no complete marker'); process.exit(2); }
const sub = t.slice(mi);
const start = sub.indexOf('{');
const end = sub.lastIndexOf('}');
if (start < 0 || end < start) { console.error('no json'); process.exit(2); }
const o = JSON.parse(sub.slice(start, end + 1));
const a = o.averages;
console.log(JSON.stringify({
  id: '$id',
  env: process.env.ITER_ENV_DESC || '',
  valAuc: a.valAuc,
  valLoss: a.valLoss,
  valBrier: a.valBrier,
  valPrAucLoss: a.valPrAucLoss,
}));
" >>"$OUT"
  rm -f "$log"
}

# Baseline 2026-05: backtest AUC≈0.726, recall≈0.78, spec≈0.56, FP=72/FN=255 — sweep LR/batch/seq
# around defaults (seq=64 batch=64 lr=0.0012) + dropout / focal / loss-class multiplier.

export ITER_ENV_DESC='AI_MODEL_LEARNING_RATE=0.001'
run_iter 1 AI_MODEL_LEARNING_RATE=0.001

export ITER_ENV_DESC='AI_MODEL_LEARNING_RATE=0.0014'
run_iter 2 AI_MODEL_LEARNING_RATE=0.0014

export ITER_ENV_DESC='AI_MODEL_BATCH_SIZE=48'
run_iter 3 AI_MODEL_BATCH_SIZE=48

export ITER_ENV_DESC='AI_MODEL_BATCH_SIZE=32'
run_iter 4 AI_MODEL_BATCH_SIZE=32

export ITER_ENV_DESC='AI_MODEL_SEQUENCE_LENGTH=48'
run_iter 5 AI_MODEL_SEQUENCE_LENGTH=48

export ITER_ENV_DESC='AI_MODEL_SEQUENCE_LENGTH=56'
run_iter 6 AI_MODEL_SEQUENCE_LENGTH=56

export ITER_ENV_DESC='AI_MODEL_DROPOUT_RATE=0.26'
run_iter 7 AI_MODEL_DROPOUT_RATE=0.26

export ITER_ENV_DESC='AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER=1.12'
run_iter 8 AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER=1.12

export ITER_ENV_DESC='AI_MODEL_FOCAL_GAMMA=1.35 AI_MODEL_FOCAL_ALPHA=0.22'
run_iter 9 AI_MODEL_FOCAL_GAMMA=1.35 AI_MODEL_FOCAL_ALPHA=0.22

export ITER_ENV_DESC='AI_MODEL_DENSE_UNITS_2=0'
run_iter 10 AI_MODEL_DENSE_UNITS_2=0

unset ITER_ENV_DESC
echo "Wrote $OUT" >&2
