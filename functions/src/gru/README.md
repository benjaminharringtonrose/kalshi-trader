# GRU module layout

All paths below are relative to `functions/` when invoked via npm scripts.

```text
src/gru/
├── datasets/          # Training data sources + offline synthetic JSONL
├── training/          # Feature schema, labels, trainer, training config snapshots
├── models/            # Live inference, TF runtime, strike preview
├── evaluation/        # Backtest, gate parity, loss metrics, tabular baseline
└── reports/           # Archived train/backtest JSON (not source code)
    ├── backtesting/
    └── training/
```

| Directory | Key files |
| --------- | --------- |
| `datasets/` | `training-data.ts`, `synthetic-trade-dataset.ts`, `synthetic-settled.jsonl` |
| `training/` | `features.ts`, `labels.ts`, `trainer.ts`, `training-config-snapshot.ts` |
| `models/` | `inference.ts`, `tf-runtime.ts`, `strike-preview.ts` |
| `evaluation/` | `backtest.ts`, `ai-gate.ts`, `loss-metrics.ts`, `tabular-baseline.ts` |
| `reports/` | `backtesting/<M-D-YYYY>/<modelVersion>.json`, `training/…`, `generate-backtest-canvases.ts` |

**Docs:** [`docs/BACKTEST.md`](../../../docs/BACKTEST.md) — what `npm run backtest` evaluates (Firestore settled trades, sequence windows, OOS slice, metrics). Ops commands: [`docs/WORKFLOW.md`](../../../docs/WORKFLOW.md).

Persisted model weights remain in Cloud Storage (`ai-models/gru/…`), not under this tree.
