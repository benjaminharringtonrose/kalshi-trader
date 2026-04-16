/**
 * Backfill `paperTrade` boolean on existing Firestore `trades` docs.
 *
 * Strategy (in priority order):
 * 1. If the trade already has `paperTrade` set, skip.
 * 2. Join with `activityLogs` by `tradeId` — activity logs have `paperTrade: boolean`.
 * 3. Fall back to order-ID heuristic: `yesOrderId` or `noOrderId` starts with "paper-".
 *
 * Run:
 *   cd functions && npm run backfill:paper:flag
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";
const BATCH_SIZE = 400;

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

function orderIdLooksPaper(doc: Record<string, unknown>): boolean {
  const yes = typeof doc["yesOrderId"] === "string" ? doc["yesOrderId"] as string : "";
  const no = typeof doc["noOrderId"] === "string" ? doc["noOrderId"] as string : "";
  return yes.startsWith("paper-") || no.startsWith("paper-");
}

async function main(): Promise<void> {
  const projectId = initAdmin();
  const db = admin.firestore();

  console.log(`[backfill] Loading activity logs for tradeId→paperTrade map...`);
  const logSnap = await db.collection("activityLogs").get();
  const paperByTradeId = new Map<string, boolean>();
  for (const d of logSnap.docs) {
    const data = d.data() as { tradeId?: string; paperTrade?: boolean };
    if (data.tradeId && typeof data.paperTrade === "boolean") {
      paperByTradeId.set(data.tradeId, data.paperTrade);
    }
  }
  console.log(`[backfill] Activity-log map: ${paperByTradeId.size} entries`);

  console.log(`[backfill] Loading trades...`);
  const tradeSnap = await db.collection("trades").get();
  const total = tradeSnap.size;

  const toUpdate: { ref: FirebaseFirestore.DocumentReference; paperTrade: boolean }[] = [];

  for (const d of tradeSnap.docs) {
    const data = d.data() as Record<string, unknown>;
    if (typeof data["paperTrade"] === "boolean") continue;

    const tradeId = d.id;
    const fromLog = paperByTradeId.get(tradeId);
    if (fromLog !== undefined) {
      toUpdate.push({ ref: d.ref, paperTrade: fromLog });
      continue;
    }

    toUpdate.push({ ref: d.ref, paperTrade: orderIdLooksPaper(data) });
  }

  if (toUpdate.length === 0) {
    console.log(`[backfill] All ${total} trades already have paperTrade set. Nothing to do.`);
    return;
  }

  const paperCount = toUpdate.filter((u) => u.paperTrade).length;
  const liveCount = toUpdate.length - paperCount;
  console.log(
    `[backfill] Backfilling ${toUpdate.length}/${total} trades (${paperCount} paper, ${liveCount} live)...`,
  );

  let written = 0;
  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const chunk = toUpdate.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const { ref, paperTrade } of chunk) {
      batch.update(ref, { paperTrade });
    }
    await batch.commit();
    written += chunk.length;
    console.log(`[backfill] Updated ${written}/${toUpdate.length}...`);
  }

  console.log(
    `[backfill] Done. project=${projectId} total=${total} updated=${written} (paper=${paperCount} live=${liveCount})`,
  );
}

main().catch((err) => {
  console.error("[backfill] Failed:", err);
  process.exitCode = 1;
});
