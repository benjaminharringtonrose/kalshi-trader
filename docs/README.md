# Documentation index

| Doc                                                                  | Contents                                                                                                                      |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| [BACKEND.md](./BACKEND.md)                                           | Firebase Functions runtime, cycle-mode dispatcher, Firestore model, AI training/inference + bot gating, env defaults, scripts |
| [STRATEGY.md](./STRATEGY.md)                                         | Scanner gates, EV directional strategy, IOC execution, exits, per-trade P&L settlement                                        |
| [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md)                   | High-level flowchart: cycle-mode selection → entries → exits → settlement                                                     |
| [ENTRY_LOGIC_FLOW.md](./ENTRY_LOGIC_FLOW.md)                         | Per-candidate entry pipeline: scanner filters, strategy gates, edge, signal build                                             |
| [FRONTEND.md](./FRONTEND.md)                                         | Expo app, Redux, Controls dashboard, AI model surfaces, tabs                                                                  |
| [PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md)                     | Trade-taken iOS push via Expo + Firestore trigger, setup, deploy, troubleshooting                                             |
| [BACKTEST.md](./BACKTEST.md)                                         | GRU offline backtest: training-parity sequences, OOS slice, metrics, CLI flags                                                |
| [WORKFLOW.md](./WORKFLOW.md)                                         | GRU train/promote/backtest ops, script reference, artifact paths under `functions/src/gru/`                                   |
| [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md)                               | GRU training/inference pipeline + threshold-only gating semantics                                                             |
| [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md)     | Predicted-win false positives: Coinbase context at entry, root causes, mitigations                                            |
| [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)                             | GRU train/backtest run log and **current baseline** metrics                                                                   |
| [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md)   | AI label + strike-distance interplay                                                                                          |
