/**
 * Delete only paper-mode trade docs from Firestore `trades`.
 *
 * Detection rule:
 * - Trade is considered paper if `yesOrderId` or `noOrderId` starts with "paper-".
 *
 * Auth:
 * - GOOGLE_APPLICATION_CREDENTIALS, or
 * - functions/service-account.json, or
 * - ADC fallback.
 *
 * Run:
 *   cd functions && npm run reset:paper:trades
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";
const BATCH_SIZE = 400;

type TradeDoc = {
  yesOrderId?: string;
  noOrderId?: string;
};

function isPaperTrade(t: TradeDoc): boolean {
  const yes = typeof t.yesOrderId === "string" ? t.yesOrderId : "";
  const no = typeof t.noOrderId === "string" ? t.noOrderId : "";
  return yes.startsWith("paper-") || no.startsWith("paper-");
}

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

async function main(): Promise<void> {
  const projectId = initAdmin();
  const db = admin.firestore();
  const snap = await db.collection("trades").get();

  const paperDocs = snap.docs.filter((d) => isPaperTrade(d.data() as TradeDoc));
  const total = snap.size;
  const toDelete = paperDocs.length;

  if (toDelete === 0) {
    console.log(`[reset:paper:trades] No paper trades found. total=${total}`);
    return;
  }

  let deleted = 0;
  for (let i = 0; i < paperDocs.length; i += BATCH_SIZE) {
    const chunk = paperDocs.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const d of chunk) batch.delete(d.ref);
    await batch.commit();
    deleted += chunk.length;
    console.log(
      `[reset:paper:trades] Deleted ${deleted}/${toDelete} paper trades...`,
    );
  }

  console.log(
    `[reset:paper:trades] Done. project=${projectId} total=${total} deleted=${deleted} kept=${total - deleted}`,
  );
}

main().catch((err) => {
  console.error("[reset:paper:trades] Failed:", err);
  process.exitCode = 1;
});
