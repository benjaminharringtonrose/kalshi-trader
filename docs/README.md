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
| [AI_MODEL_FLOW.md](./AI_MODEL_FLOW.md)                               | GRU training/inference pipeline + gating semantics                                                                            |
| [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md)     | In-band FP cohort: Coinbase context at entry, root causes, mitigations                                                        |
| [AI_FP_RETRAINING_EXPERIMENTS.md](./AI_FP_RETRAINING_EXPERIMENTS.md) | Retrain-only playbook to reduce GRU false positives (env grids, features, baselines)                                          |
| [AI_MODEL_FUNDAMENTAL_IMPROVEMENTS.md](./AI_MODEL_FUNDAMENTAL_IMPROVEMENTS.md) | Strategic roadmap: labels, objectives, features, architecture, evaluation                                            |
| [AI_GRU_RUN_LOG.md](./AI_GRU_RUN_LOG.md)                             | GRU train/backtest run log and **current baseline** metrics                                                                   |
| [AI_TRADE_OUTCOME_AND_STRIKE.md](./AI_TRADE_OUTCOME_AND_STRIKE.md)   | AI label + strike-distance interplay                                                                                          |
