/**
 * Regenerate Cursor canvas charts from archived backtest JSON.
 *
 * Run: cd functions && npm run backtest:canvases
 *
 * Also invoked automatically at the end of `npm run backtest` (unless
 * GRU_BACKTEST_CANVAS=0). Output: `.cursor/projects/<repo>/canvases/*.canvas.tsx`
 * (override with GRU_BACKTEST_CANVAS_DIR).
 */

import { refreshBacktestMetricCanvases } from "../gru/reports/generate-backtest-canvases";

function main(): void {
  const paths = refreshBacktestMetricCanvases();
  if (paths.length === 0) {
    console.log(
      "No backtest canvases written (no archives, or GRU_BACKTEST_CANVAS=0).",
    );
    return;
  }
  console.log(`Wrote ${paths.length} canvas file(s):`);
  for (const p of paths) console.log(`  ${p}`);
}

main();
