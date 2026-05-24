# Documentation index

| Doc | Contents |
| --- | -------- |
| [BACKEND.md](./BACKEND.md) | Firebase Functions runtime, scheduler, Firestore, AI model training/inference + bot gating behavior, env defaults, trading-cycle performance |
| [STRATEGY.md](./STRATEGY.md) | Scanner gates, EV directional strategy, IOC execution, exits |
| [TRADE_DECISION_FLOW.md](./TRADE_DECISION_FLOW.md) | Simple flowchart: scan → signal → executor → exit → settlement |
| [ENTRY_LOGIC_FLOW.md](./ENTRY_LOGIC_FLOW.md) | Entry-only flowchart: scanner filters, gates, edge, signal build |
| [FRONTEND.md](./FRONTEND.md) | Expo app, Redux, Controls dashboard, AI model surfaces (dashboard + analysis), tabs |
| [PUSH_NOTIFICATIONS.md](./PUSH_NOTIFICATIONS.md) | Trade-taken iOS push via Expo + Firestore trigger, setup, deploy, troubleshooting |
| [BACKEND_LATENCY_FOLLOWUPS.md](./BACKEND_LATENCY_FOLLOWUPS.md) | Pointer to remaining latency ideas (see BACKEND) |
| [BACKTEST.md](./BACKTEST.md) | LSTM offline backtest: training-parity sequences, OOS slice, metrics, CLI flags |
| [AI_FALSE_POSITIVE_ANALYSIS.md](./AI_FALSE_POSITIVE_ANALYSIS.md) | In-band FP cohort: Coinbase context at entry, root causes, model/strategy mitigations |
