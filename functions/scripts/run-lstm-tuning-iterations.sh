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

export ITER_ENV_DESC='AI_MODEL_LEARNING_RATE=0.0008'
run_iter 1 AI_MODEL_LEARNING_RATE=0.0008

export ITER_ENV_DESC='AI_MODEL_LEARNING_RATE=0.0015'
run_iter 2 AI_MODEL_LEARNING_RATE=0.0015

export ITER_ENV_DESC='AI_MODEL_EPOCHS=30 AI_MODEL_LEARNING_RATE=0.0009'
run_iter 3 AI_MODEL_EPOCHS=30 AI_MODEL_LEARNING_RATE=0.0009

export ITER_ENV_DESC='AI_MODEL_BATCH_SIZE=12'
run_iter 4 AI_MODEL_BATCH_SIZE=12

export ITER_ENV_DESC='AI_MODEL_BATCH_SIZE=6'
run_iter 5 AI_MODEL_BATCH_SIZE=6

export ITER_ENV_DESC='AI_MODEL_SEQUENCE_LENGTH=18 AI_MODEL_LSTM_UNITS=32 AI_MODEL_DENSE_UNITS=24'
run_iter 6 AI_MODEL_SEQUENCE_LENGTH=18 AI_MODEL_LSTM_UNITS=32 AI_MODEL_DENSE_UNITS=24

export ITER_ENV_DESC='AI_MODEL_SEQUENCE_LENGTH=24 AI_MODEL_LSTM_UNITS=32 AI_MODEL_DENSE_UNITS=24'
run_iter 7 AI_MODEL_SEQUENCE_LENGTH=24 AI_MODEL_LSTM_UNITS=32 AI_MODEL_DENSE_UNITS=24

export ITER_ENV_DESC='AI_MODEL_DROPOUT_RATE=0.25'
run_iter 8 AI_MODEL_DROPOUT_RATE=0.25

export ITER_ENV_DESC='AI_MODEL_AUTO_CLASS_WEIGHT=false'
run_iter 9 AI_MODEL_AUTO_CLASS_WEIGHT=false

export ITER_ENV_DESC='AI_MODEL_FOCAL_GAMMA=1.2 AI_MODEL_LEARNING_RATE=0.001'
run_iter 10 AI_MODEL_FOCAL_GAMMA=1.2 AI_MODEL_LEARNING_RATE=0.001

unset ITER_ENV_DESC
echo "Wrote $OUT" >&2
