# Backend Bug Audit (functions/src)

Date: 2026-04-08

Scope reviewed:

- Core orchestration/state/config
- Entry path and execution
- Exit and settlement
- Integrations/retry/validation
- Observability/utilities/scripts

## Executive summary (top 3 risks)

1. **High**: Directional live IOC retries can create real fills that are not persisted when each attempt fills below the minimum acceptable threshold.
2. **High**: Exit flow settles only one open trade record per ticker even when position was built via multiple entries/top-ups.
3. **Medium**: `reset_paper` command performs multi-step destructive operations without transactional protection, allowing partial reset states if any step fails.

Suggested remediation order:

1. Fix directional IOC accounting gap, 2) fix multi-trade exit settlement correctness, 3) harden reset flow idempotency/atomicity, then address medium/low operational issues.

---

## Findings

### 1) Directional IOC retry can leave untracked live exposure

- **Severity**: high
- **Affected file/symbol**: `functions/src/executor.ts` (`executeDirectionalLive`, `retry(placeOrder, { shouldAccept })`)
- **Evidence (code path + scenario)**:
  - Live directional orders use IOC and retry up to 3 times.
  - Acceptance requires `filled >= minFilled` (typically at least 5, capped by requested size).
  - If each attempt partially fills below threshold (e.g. fills of 2, 2, 1), retries continue and finally return failure.
  - On failure, code returns warning alert and **does not persist trade/position** for those partial IOC fills.
- **Impact**:
  - Real account can accumulate contracts while backend state shows no position.
  - Risk limits, exit monitor, and PnL attribution become inaccurate.
- **Recommended fix**:
  - Track cumulative fills and cost across attempts and persist any non-zero executed quantity.
  - Alternatively, stop retrying after first non-zero fill and persist that partial as an open trade/position (with status metadata).
  - Emit explicit alert/activity row when accepted below target-size policy.
- **Test/verification notes**:
  - Mock order API to return partial IOC fills below threshold on multiple attempts.
  - Assert persisted `trades`/`positions` reflect actual filled contracts and cost.
  - Assert no silent exposure when function returns non-success path.

### 2) Exit flow settles only one trade doc for multi-entry positions

- **Severity**: high
- **Affected file/symbol**: `functions/src/exit-monitor.ts` (`checkExits`, `openTrade = trades.find(...)`)
- **Evidence (code path + scenario)**:
  - Position can be increased via top-ups, creating multiple `open` trade documents for the same ticker.
  - On exit, code finds only the first matching open trade and marks only that one as `settled` with full exit PnL.
  - Remaining open trade docs for the ticker stay open despite position being deleted.
- **Impact**:
  - Trade ledger becomes inconsistent with positions.
  - Daily realized PnL and historical analytics can be distorted.
  - Later settlement backfill/reconcile paths may misattribute or double-handle PnL.
- **Recommended fix**:
  - Mirror settlement allocator logic used elsewhere: gather all open trades for ticker and distribute realized exit PnL proportionally by `totalCost` (or exact leg-level attribution if available).
  - Mark all ticker-matching open trades settled in same exit transaction boundary.
- **Test/verification notes**:
  - Seed two open trades for same ticker + one aggregated position.
  - Trigger exit and assert both trades are settled and PnL sums exactly to realized exit PnL.

### 3) `reset_paper` is non-atomic and can leave partial reset state

- **Severity**: medium
- **Affected file/symbol**: `functions/src/index.ts` (`commandHandler`, `reset_paper` case)
- **Evidence (code path + scenario)**:
  - Reset performs sequential writes/deletes across state, trades, positions, alerts, activity logs, risk doc, and signals.
  - Any mid-sequence failure leaves mixed old/new state (e.g. state reset but positions/trades not fully deleted).
- **Impact**:
  - Operational confusion and possible false risk/accounting signals after failed reset.
- **Recommended fix**:
  - Make reset idempotent and resumable: write reset marker/version, perform deletions, then finalize marker.
  - Prefer batched/transactional grouping where possible, with retry + compensating cleanup.
  - Return structured per-step status to UI.
- **Test/verification notes**:
  - Inject fault after each reset step and re-run reset; verify eventual clean state and no stale data.

### 4) Directional live position stores client order id not used for order placement

- **Severity**: low
- **Affected file/symbol**: `functions/src/executor.ts` (`executeDirectionalLive`)
- **Evidence (code path + scenario)**:
  - Function generates a `clientId` and stores it in position.
  - Actual order placement uses a fresh `uuidv4()` for `client_order_id`.
  - Stored client id may not match broker-side order request id.
- **Impact**:
  - Reduces traceability/debuggability for order correlation and incident response.
- **Recommended fix**:
  - Use the passed/generated `clientId` directly in `createOrder`.
- **Test/verification notes**:
  - Assert persisted `yesClientOrderId`/`noClientOrderId` equals request `client_order_id` sent to API.

### 5) Destructive script lacks explicit confirmation guard

- **Severity**: low
- **Affected file/symbol**: `functions/src/scripts/reset-paper-trades.ts`
- **Evidence (code path + scenario)**:
  - Script deletes all docs matching paper trade heuristic immediately on execution.
  - No `--confirm`/env gate, dry-run mode, or project-id safety prompt.
- **Impact**:
  - Elevated operator error risk in shared/prod-like environments.
- **Recommended fix**:
  - Require `CONFIRM_RESET_PAPER_TRADES=true` (or CLI flag), print target project + delete count before execution.
  - Add dry-run default mode.
- **Test/verification notes**:
  - Verify script exits without deletion unless explicit confirmation is provided.
  - Verify dry-run reports planned deletes accurately.

---

## Residual risk / gaps

- No runtime fault-injection was executed in this audit; findings are static-code validated and scenario-driven.
- Performance concerns (latency/headroom) were reviewed opportunistically but not benchmarked.

