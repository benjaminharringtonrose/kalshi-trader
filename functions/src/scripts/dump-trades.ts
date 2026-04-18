/**
 * Dump all Firestore `trades` docs to a JSON file for offline analysis.
 *
 * The output includes:
 * - Raw trade documents (with document IDs)
 * - Heuristics that may help identify when live trading likely began
 * - Summary counts by day and by classification bucket
 *
 * Output:
 * - functions/reports/trades-dump.json (default)
 * - override with TRADES_DUMP_OUT (absolute or relative path)
 *
 * Run:
 *   cd functions && npm run dump:trades
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

type JsonRecord = Record<string, unknown>;

function initAdmin(): string {
  if (admin.apps.length) {
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }

  const credsFromEnv = process.env["GOOGLE_APPLICATION_CREDENTIALS"];
  if (credsFromEnv) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: process.env["GCLOUD_PROJECT"] ?? DEFAULT_PROJECT,
    });
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }

  const localKeyPath = path.resolve(process.cwd(), "service-account.json");
  if (fs.existsSync(localKeyPath)) {
    admin.initializeApp({
      credential: admin.credential.cert(localKeyPath),
    });
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }

  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId: process.env["GCLOUD_PROJECT"] ?? DEFAULT_PROJECT,
  });
  return admin.app().options.projectId ?? DEFAULT_PROJECT;
}

function outputPath(): string {
  const override = process.env["TRADES_DUMP_OUT"]?.trim();
  if (!override) {
    return path.resolve(process.cwd(), "reports", "trades-dump.json");
  }
  return path.isAbsolute(override)
    ? override
    : path.resolve(process.cwd(), override);
}

function plainValue(value: unknown): unknown {
  if (value instanceof admin.firestore.Timestamp) {
    return {
      iso: value.toDate().toISOString(),
      ms: value.toMillis(),
    };
  }

  if (Array.isArray(value)) {
    return value.map((entry) => plainValue(entry));
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as JsonRecord).map(([k, v]) => [
      k,
      plainValue(v),
    ]);
    return Object.fromEntries(entries);
  }

  return value;
}

function timestampMs(value: unknown): number | null {
  if (value instanceof admin.firestore.Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  if (value && typeof value === "object") {
    const seconds = (value as { seconds?: unknown }).seconds;
    const nanoseconds = (value as { nanoseconds?: unknown }).nanoseconds;
    if (typeof seconds === "number" && Number.isFinite(seconds)) {
      const nanos =
        typeof nanoseconds === "number" && Number.isFinite(nanoseconds)
          ? nanoseconds
          : 0;
      return seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return null;
}

function isoOrNull(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

function orderIdLooksPaper(doc: JsonRecord): boolean {
  const yes = typeof doc["yesOrderId"] === "string" ? (doc["yesOrderId"] as string) : "";
  const no = typeof doc["noOrderId"] === "string" ? (doc["noOrderId"] as string) : "";
  return yes.startsWith("paper-") || no.startsWith("paper-");
}

function classifyTrade(trade: JsonRecord, orderIdLooksPaperTrade: boolean): string {
  const paperFromTradeField =
    typeof trade["paperTrade"] === "boolean" ? (trade["paperTrade"] as boolean) : null;
  if (paperFromTradeField === true) return "paper_via_trade_flag";
  if (paperFromTradeField === false) return "live_via_trade_flag";
  if (orderIdLooksPaperTrade) return "paper_via_order_id";
  if (
    typeof trade["yesOrderId"] === "string" ||
    typeof trade["noOrderId"] === "string"
  ) {
    return "liveish_has_order_id";
  }
  return "unknown_no_order_id";
}

function correlationBucket(
  paperFromTradeField: boolean | null,
  orderIdLooksPaperTrade: boolean,
): string {
  if (paperFromTradeField === false && orderIdLooksPaperTrade) {
    return "mismatch_live_trade_vs_paper_order_id";
  }
  if (paperFromTradeField === true && !orderIdLooksPaperTrade) {
    return "paper_trade_without_paper_order_prefix";
  }
  return "consistent";
}

function increment(counter: Record<string, number>, key: string): void {
  counter[key] = (counter[key] ?? 0) + 1;
}

async function main(): Promise<void> {
  const projectId = initAdmin();
  const db = admin.firestore();
  const out = outputPath();

  console.log("[dump:trades] Loading trades...");
  const tradeSnap = await db.collection("trades").get();

  const bucketCounts: Record<string, number> = {};
  const countsByDay: Record<string, Record<string, number>> = {};
  const correlationCounts: Record<string, number> = {};
  const suspiciousTrades: Array<Record<string, unknown>> = [];

  const trades = tradeSnap.docs
    .map((doc) => {
      const trade = doc.data() as JsonRecord;
      const tradeId = doc.id;

      const createdMs =
        timestampMs(trade["createdAt"]) ??
        timestampMs(trade["openedAt"]) ??
        timestampMs(trade["timestamp"]);
      const dayKey =
        createdMs === null ? "unknown" : new Date(createdMs).toISOString().slice(0, 10);

      const paperFromTradeField =
        typeof trade["paperTrade"] === "boolean" ? (trade["paperTrade"] as boolean) : null;
      const paperByOrderId = orderIdLooksPaper(trade);

      const classification = classifyTrade(trade, paperByOrderId);
      const correlation = correlationBucket(paperFromTradeField, paperByOrderId);

      increment(bucketCounts, classification);
      increment(correlationCounts, correlation);
      countsByDay[dayKey] ??= {};
      increment(countsByDay[dayKey]!, classification);

      const orderIds = [
        typeof trade["yesOrderId"] === "string" ? trade["yesOrderId"] : null,
        typeof trade["noOrderId"] === "string" ? trade["noOrderId"] : null,
      ].filter((value): value is string => Boolean(value));

      if (correlation !== "consistent") {
        suspiciousTrades.push({
          tradeId,
          createdAtIso: isoOrNull(createdMs),
          classification,
          correlation,
          heuristics: {
            paperFromTradeField,
            paperByOrderId,
            hasAnyOrderId: orderIds.length > 0,
            orderIds,
          },
        });
      }

      return {
        tradeId,
        createdAtMs: createdMs,
        createdAtIso: isoOrNull(createdMs),
        inferredDay: dayKey,
        classification,
        correlation,
        heuristics: {
          paperFromTradeField,
          paperByOrderId,
          hasAnyOrderId: orderIds.length > 0,
          orderIds,
        },
        trade: plainValue(trade),
      };
    })
    .sort(
      (a, b) =>
        (a.createdAtMs ?? Number.MAX_SAFE_INTEGER) -
        (b.createdAtMs ?? Number.MAX_SAFE_INTEGER),
    );

  const days = Object.keys(countsByDay).sort();
  const candidateRealStartDays = days
    .map((day) => ({
      day,
      counts: countsByDay[day]!,
      unknownNoOrderId: countsByDay[day]!["unknown_no_order_id"] ?? 0,
      liveishHasOrderId: countsByDay[day]!["liveish_has_order_id"] ?? 0,
      liveViaFlag: countsByDay[day]!["live_via_trade_flag"] ?? 0,
      paperViaFlag: countsByDay[day]!["paper_via_trade_flag"] ?? 0,
      paperViaOrderId: countsByDay[day]!["paper_via_order_id"] ?? 0,
    }))
    .filter(
      (row) =>
        row.liveishHasOrderId > 0 ||
        row.liveViaFlag > 0 ||
        row.unknownNoOrderId > 0,
    );

  const payload = {
    fetchedAt: new Date().toISOString(),
    projectId,
    docPaths: {
      trades: "trades/*",
    },
    summary: {
      tradeCount: trades.length,
      countsByClassification: bucketCounts,
      countsByCorrelation: correlationCounts,
      firstTradeAt: trades[0]?.createdAtIso ?? null,
      lastTradeAt: trades[trades.length - 1]?.createdAtIso ?? null,
      countsByDay,
      candidateRealStartDays,
      suspiciousTradeCount: suspiciousTrades.length,
      suspiciousTrades: suspiciousTrades.slice(0, 100),
    },
    trades,
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(
    `[dump:trades] Wrote ${out}\n` +
      `  trades=${trades.length}\n` +
      `  classifications=${Object.keys(bucketCounts).length}\n` +
      `  firstTrade=${payload.summary.firstTradeAt ?? "n/a"}\n` +
      `  lastTrade=${payload.summary.lastTradeAt ?? "n/a"}`,
  );
}

main().catch((err) => {
  console.error("[dump:trades] Failed:", err);
  process.exitCode = 1;
});
