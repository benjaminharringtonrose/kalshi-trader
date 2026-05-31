#!/usr/bin/env bash
# Ten FP-reduction experiments (baseline env + one override each), then promote the best.
# Results: functions/.gru-fp-sweep-results.jsonl
# Usage: cd functions && bash scripts/run-gru-fp-sweep.sh
set -euo pipefail
cd "$(dirname "$0")/.."

RESULTS_JSONL=".gru-fp-sweep-results.jsonl"
BASELINE_MODEL="2026-05-31-dbe5983e"
BASELINE_FP=29
SWEEP_LOG="training-results/fp-sweep-$(date +%H-%M).log"

: >"${RESULTS_JSONL}"
exec > >(tee -a "${SWEEP_LOG}") 2>&1

echo "FP sweep started $(date -Iseconds)"
echo "Baseline reference: ${BASELINE_MODEL} (${BASELINE_FP} FP @ 0.68)"

run_one() {
  local id="$1"
  local name="$2"
  shift 2
  echo ""
  echo "========== Experiment ${id}/10: ${name} =========="
  # shellcheck disable=SC2048,SC2086
  env TRAIN_SAVE=1 "$@" ./scripts/run-gru-train-and-backtest.sh

  python3 <<PY
import json, glob, os

id = int("${id}")
name = """${name}"""

train_files = sorted(glob.glob("training-results/5-31-2026/model-metrics-*.json"), key=os.path.getmtime)
bt_files = sorted(glob.glob("backtesting-results/5-31-2026/backtest-metrics-*.json"), key=os.path.getmtime)
train_path = train_files[-1]
bt_path = bt_files[-1]
t = json.load(open(train_path))
b = json.load(open(bt_path))
p = t["promotedRun"]
c = b["result"]["confusion"]
m = b["result"]["metrics"]
row = {
  "id": id,
  "name": name,
  "modelVersion": p["modelVersion"],
  "trainArchive": train_path,
  "backtestArchive": bt_path,
  "fp": c["fp"],
  "fn": c["fn"],
  "tp": c["tp"],
  "tn": c["tn"],
  "precision": m["precision"],
  "recall": m["recall"],
  "auc": m["auc"],
  "prAucLoss": m["prAucLoss"],
  "meanProbLoss": b["result"].get("meanProbActualLosses"),
  "meanProbWin": b["result"].get("meanProbActualWins"),
}
with open("${RESULTS_JSONL}", "a") as f:
  f.write(json.dumps(row) + "\n")
print(f"Recorded {p['modelVersion']} FP={c['fp']} FN={c['fn']} recall={m['recall']:.3f}")
PY
}

# 1 — known strong FP from prior manual run
run_one 1 "fp_weight_4" \
  AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=4

run_one 2 "fp_weight_5" \
  AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=5

run_one 3 "label_deadzone_2" \
  AI_MODEL_LABEL_DEADZONE_PNL=2

run_one 4 "label_deadzone_5" \
  AI_MODEL_LABEL_DEADZONE_PNL=5

run_one 5 "fp_weight_4_deadzone_2" \
  AI_MODEL_LOSS_OBJECTIVE_FP_WEIGHT=4 \
  AI_MODEL_LABEL_DEADZONE_PNL=2

run_one 6 "focal_alpha_0.10" \
  AI_MODEL_FOCAL_ALPHA=0.10

run_one 7 "focal_alpha_0.12" \
  AI_MODEL_FOCAL_ALPHA=0.12

run_one 8 "enable_targetmovez" \
  AI_MODEL_DISABLE_FEATURE_GROUPS=strategy,time,topup

run_one 9 "class_weight_1.25" \
  AI_MODEL_LOSS_CLASS_WEIGHT_MULTIPLIER=1.25

run_one 10 "dropout_0.30" \
  AI_MODEL_DROPOUT_RATE=0.30

echo ""
echo "========== Selecting best run =========="
BEST=$(python3 <<'PY'
import json

rows = [json.loads(l) for l in open(".gru-fp-sweep-results.jsonl") if l.strip()]

def fair_row(r):
    bt = json.load(open(r["backtestArchive"]))
    n = bt["result"]["evaluatedSequences"]
    dz = bt["backtestConfig"]["trainingConfig"]["aiModel"].get("labelDeadzonePnl", 0)
    return n, dz

# Only rank runs on full Firestore slice (deadzone=0, ~2080 sequences)
fair = [r for r in rows if fair_row(r)[1] == 0 and fair_row(r)[0] >= 2000]
if not fair:
    fair = rows
fair.sort(key=lambda r: (r["fp"], r["fn"], -r["recall"], -r["auc"]))
best = fair[0]
print(best["modelVersion"])
with open(".gru-fp-sweep-best.json", "w") as f:
  json.dump({"best": best, "bestFairOnly": True, "all": rows, "fairRanked": fair}, f, indent=2)
for r in fair:
  mark = " <-- BEST" if r["modelVersion"] == best["modelVersion"] else ""
  print(f"  #{r['id']} {r['name']}: FP={r['fp']} FN={r['fn']} prec={r['precision']*100:.1f}% recall={r['recall']*100:.1f}% {r['modelVersion']}{mark}")
PY
)

echo "Promoting ${BEST} ..."
npm run build
node lib/scripts/promote-gru-model-version.js "${BEST}"
npm run backtest

echo "FP sweep complete. Best: ${BEST} (see .gru-fp-sweep-best.json)"
