/**
 * Analyze timing patterns between settled losses using dump:trades output.
 *
 * Input:
 * - functions/reports/trades-dump.json (default)
 * - override with TRADES_DUMP_IN (absolute or relative path)
 *
 * Output:
 * - functions/reports/loss-trends-analysis.json (default)
 * - override with LOSS_TRENDS_OUT (absolute or relative path)
 *
 * Run:
 *   cd functions && npm run analyze:loss:trends
 */

import * as fs from "fs";
import * as path from "path";

type DumpTradeEnvelope = {
  tradeId?: string;
  classification?: string;
  trade?: {
    id?: string;
    ticker?: string;
    createdAt?: string;
    settledAt?: string | null;
    status?: string;
    paperTrade?: boolean;
    pnl?: number | null;
  };
};

type DumpFile = {
  fetchedAt?: string;
  projectId?: string;
  trades?: DumpTradeEnvelope[];
};

type SettledTrade = {
  id: string;
  ticker: string;
  settledAtIso: string;
  settledAtMs: number;
  pnl: number;
  isPaper: boolean;
};

type GapRecord = {
  prevLossTradeId: string;
  prevLossTicker: string;
  prevSettledAtIso: string;
  currentLossTradeId: string;
  currentLossTicker: string;
  currentSettledAtIso: string;
  gapMinutes: number;
  prevHourEt: number;
  currentHourEt: number;
  currentDayOfWeekEt: string;
};

type Stats = {
  min: number;
  p10: number;
  p25: number;
  median: number;
  avg: number;
  p75: number;
  p90: number;
  max: number;
};

const ET_HOUR_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
});

const ET_WEEKDAY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
});

function resolveInPath(): string {
  const override = process.env["TRADES_DUMP_IN"]?.trim();
  const rel = override || "reports/trades-dump.json";
  return path.isAbsolute(rel) ? rel : path.resolve(process.cwd(), rel);
}

function resolveOutPath(): string {
  const override = process.env["LOSS_TRENDS_OUT"]?.trim();
  const rel = override || "reports/loss-trends-analysis.json";
  return path.isAbsolute(rel) ? rel : path.resolve(process.cwd(), rel);
}

function isPaperTrade(row: DumpTradeEnvelope): boolean {
  const explicit = row.trade?.paperTrade;
  if (typeof explicit === "boolean") return explicit;
  return (row.classification ?? "").startsWith("paper_");
}

function toSettledTrades(rows: DumpTradeEnvelope[]): SettledTrade[] {
  const out: SettledTrade[] = [];
  for (const row of rows) {
    const t = row.trade;
    if (!t) continue;
    if (t.status !== "settled") continue;
    if (typeof t.pnl !== "number" || !Number.isFinite(t.pnl)) continue;
    const settledIso = t.settledAt || t.createdAt;
    if (!settledIso) continue;
    const settledMs = Date.parse(settledIso);
    if (!Number.isFinite(settledMs)) continue;
    out.push({
      id: t.id || row.tradeId || "unknown",
      ticker: t.ticker || "",
      settledAtIso: new Date(settledMs).toISOString(),
      settledAtMs: settledMs,
      pnl: t.pnl,
      isPaper: isPaperTrade(row),
    });
  }
  return out.sort((a, b) => a.settledAtMs - b.settledAtMs);
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  const weight = idx - lo;
  return sorted[lo]! * (1 - weight) + sorted[hi]! * weight;
}

function stats(values: number[]): Stats {
  const s = [...values].sort((a, b) => a - b);
  const avg = s.reduce((sum, x) => sum + x, 0) / s.length;
  return {
    min: s[0]!,
    p10: quantile(s, 0.1),
    p25: quantile(s, 0.25),
    median: quantile(s, 0.5),
    avg,
    p75: quantile(s, 0.75),
    p90: quantile(s, 0.9),
    max: s[s.length - 1]!,
  };
}

function hourEt(ms: number): number {
  const p = ET_HOUR_FMT.formatToParts(new Date(ms)).find((x) => x.type === "hour");
  const n = Number(p?.value ?? "");
  return Number.isFinite(n) ? n : -1;
}

function weekdayEt(ms: number): string {
  return ET_WEEKDAY_FMT.format(new Date(ms));
}

function gapBucket(m: number): string {
  if (m < 5) return "<5m";
  if (m < 15) return "5-15m";
  if (m < 30) return "15-30m";
  if (m < 60) return "30-60m";
  if (m < 180) return "1-3h";
  if (m < 720) return "3-12h";
  if (m < 1440) return "12-24h";
  return "24h+";
}

function hourLabel(h: number): string {
  if (h < 0 || h > 23) return "unknown";
  const ampm = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `ET ${h12} ${ampm}`;
}

function analyzeSegment(settled: SettledTrade[]) {
  const losses = settled.filter((t) => t.pnl < 0);
  const gaps: GapRecord[] = [];
  for (let i = 1; i < losses.length; i++) {
    const prev = losses[i - 1]!;
    const cur = losses[i]!;
    const minutes = (cur.settledAtMs - prev.settledAtMs) / 60_000;
    if (!Number.isFinite(minutes) || minutes < 0) continue;
    gaps.push({
      prevLossTradeId: prev.id,
      prevLossTicker: prev.ticker,
      prevSettledAtIso: prev.settledAtIso,
      currentLossTradeId: cur.id,
      currentLossTicker: cur.ticker,
      currentSettledAtIso: cur.settledAtIso,
      gapMinutes: minutes,
      prevHourEt: hourEt(prev.settledAtMs),
      currentHourEt: hourEt(cur.settledAtMs),
      currentDayOfWeekEt: weekdayEt(cur.settledAtMs),
    });
  }

  const gapValues = gaps.map((g) => g.gapMinutes);
  const bucketCounts: Record<string, number> = {};
  for (const g of gaps) {
    const b = gapBucket(g.gapMinutes);
    bucketCounts[b] = (bucketCounts[b] ?? 0) + 1;
  }

  const byCurrentHour = Array.from({ length: 24 }, (_, h) => {
    const list = gaps.filter((g) => g.currentHourEt === h).map((g) => g.gapMinutes);
    if (list.length === 0) return null;
    return {
      hour: h,
      label: hourLabel(h),
      count: list.length,
      avgGapMinutes: list.reduce((a, b) => a + b, 0) / list.length,
      medianGapMinutes: stats(list).median,
    };
  }).filter(Boolean);

  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const byCurrentWeekday = weekdays
    .map((d) => {
      const list = gaps
        .filter((g) => g.currentDayOfWeekEt === d)
        .map((g) => g.gapMinutes);
      if (list.length === 0) return null;
      return {
        weekdayEt: d,
        count: list.length,
        avgGapMinutes: list.reduce((a, b) => a + b, 0) / list.length,
        medianGapMinutes: stats(list).median,
      };
    })
    .filter(Boolean);

  return {
    settledTrades: settled.length,
    lossTrades: losses.length,
    lossRate: settled.length > 0 ? losses.length / settled.length : 0,
    intervalsBetweenLosses: gaps.length,
    gapMinutesStats: gapValues.length > 0 ? stats(gapValues) : null,
    gapBucketDistribution: Object.entries(bucketCounts)
      .map(([bucket, count]) => ({
        bucket,
        count,
        pct: gaps.length > 0 ? count / gaps.length : 0,
      }))
      .sort((a, b) => b.count - a.count),
    byCurrentLossHourEt: byCurrentHour,
    byCurrentLossWeekdayEt: byCurrentWeekday,
    shortestGaps: [...gaps]
      .sort((a, b) => a.gapMinutes - b.gapMinutes)
      .slice(0, 12),
  };
}

function fmtMinutes(m: number): string {
  if (m < 60) return `${m.toFixed(1)}m`;
  if (m < 1440) return `${(m / 60).toFixed(2)}h`;
  return `${(m / 1440).toFixed(2)}d`;
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function printSegment(title: string, segment: ReturnType<typeof analyzeSegment>): void {
  console.log(`\n--- ${title} ---`);
  console.log(
    `  settled=${segment.settledTrades}  losses=${segment.lossTrades}  lossRate=${pct(segment.lossRate)}`,
  );
  console.log(`  intervals between losses=${segment.intervalsBetweenLosses}`);
  if (segment.gapMinutesStats) {
    const s = segment.gapMinutesStats;
    console.log(
      `  gap stats: min ${fmtMinutes(s.min)}  p25 ${fmtMinutes(s.p25)}  median ${fmtMinutes(s.median)}  avg ${fmtMinutes(s.avg)}  p75 ${fmtMinutes(s.p75)}  max ${fmtMinutes(s.max)}`,
    );
  }
  if (segment.gapBucketDistribution.length > 0) {
    console.log("  gap buckets:");
    for (const row of segment.gapBucketDistribution.slice(0, 6)) {
      console.log(
        `    ${row.bucket.padEnd(8)} n=${String(row.count).padStart(3)}  (${pct(row.pct)})`,
      );
    }
  }
}

function main(): void {
  const inPath = resolveInPath();
  const outPath = resolveOutPath();

  const raw = fs.readFileSync(inPath, "utf8");
  const dump = JSON.parse(raw) as DumpFile;
  const rows = Array.isArray(dump.trades) ? dump.trades : [];

  const settled = toSettledTrades(rows);
  const live = settled.filter((t) => !t.isPaper);
  const paper = settled.filter((t) => t.isPaper);

  const report = {
    generatedAt: new Date().toISOString(),
    source: {
      inputPath: inPath,
      outputPath: outPath,
      dumpFetchedAt: dump.fetchedAt ?? null,
      projectId: dump.projectId ?? null,
      recordsRead: rows.length,
    },
    segments: {
      all: analyzeSegment(settled),
      live: analyzeSegment(live),
      paper: analyzeSegment(paper),
    },
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  console.log("\n=== LOSS-TIMING TREND ANALYSIS ===");
  console.log(`Input:  ${inPath}`);
  console.log(`Output: ${outPath}`);
  printSegment("ALL", report.segments.all);
  if (report.segments.live.settledTrades > 0) printSegment("LIVE", report.segments.live);
  if (report.segments.paper.settledTrades > 0) printSegment("PAPER", report.segments.paper);
  console.log("");
}

main();
