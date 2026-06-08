/**
 * Copy a versioned GRU artifact prefix to `ai-models/gru/latest` and set `bot/aiModel.latest`.
 *
 * Usage (from functions/):
 *   npm run build && node lib/scripts/promote-gru-model-version.js 2026-05-31-dbe5983e
 */
import * as admin from "firebase-admin";
import type { Bucket } from "@google-cloud/storage";
import type { AiModelRunSummary } from "../types";
import {
  loadAiModelStatus,
  saveAiModelStatus,
} from "../services/firestore-service";
import { ensureAdminApp } from "../utils/firebase-admin-init";

const MODEL_ROOT_PREFIX = "ai-models/gru";

async function resolveBucket(): Promise<Bucket> {
  const projectId = ensureAdminApp();
  const configured = admin.app().options.storageBucket;
  const candidates = [
    process.env["FIREBASE_STORAGE_BUCKET"],
    process.env["GCLOUD_STORAGE_BUCKET"],
    process.env["STORAGE_BUCKET"],
    typeof configured === "string" ? configured : undefined,
    `${projectId}.appspot.com`,
    `${projectId}.firebasestorage.app`,
  ].filter((x): x is string => !!x && x.trim().length > 0);

  for (const name of [...new Set(candidates)]) {
    const probe = admin.storage().bucket(name);
    try {
      const [exists] = await probe.exists();
      if (exists) return probe;
    } catch {
      // try next
    }
  }
  throw new Error(
    `No accessible Cloud Storage bucket. Set FIREBASE_STORAGE_BUCKET. Tried: ${[...new Set(candidates)].join(", ")}`,
  );
}

async function copyPrefix(
  bucket: Bucket,
  srcPrefix: string,
  destPrefix: string,
): Promise<void> {
  const [files] = await bucket.getFiles({ prefix: srcPrefix });
  const objects = files.filter((f) => !f.name.endsWith("/"));
  if (objects.length === 0) {
    throw new Error(`No objects under gs://${bucket.name}/${srcPrefix}`);
  }
  const srcWithSlash = srcPrefix.endsWith("/") ? srcPrefix : `${srcPrefix}/`;
  for (const file of objects) {
    if (!file.name.startsWith(srcWithSlash)) continue;
    const base = file.name.slice(srcWithSlash.length);
    if (!base) continue;
    const dest = `${destPrefix}/${base}`;
    await file.copy(bucket.file(dest));
  }
  console.log(
    `Copied ${objects.length} object(s) from ${srcPrefix} to ${destPrefix}`,
  );
}

async function findRunSummary(
  modelVersion: string,
): Promise<AiModelRunSummary> {
  const snap = await admin
    .firestore()
    .collection("modelTrainingRuns")
    .where("modelVersion", "==", modelVersion)
    .limit(1)
    .get();
  if (!snap.empty) {
    return snap.docs[0]!.data() as AiModelRunSummary;
  }
  const status = await loadAiModelStatus();
  if (status?.latest?.modelVersion === modelVersion) {
    return status.latest;
  }
  throw new Error(
    `No modelTrainingRuns row for ${modelVersion}. Re-run train --save or pass a metrics JSON path.`,
  );
}

async function main(): Promise<void> {
  const modelVersion = process.argv[2]?.trim();
  if (!modelVersion) {
    console.error(
      "Usage: node lib/scripts/promote-gru-model-version.js <modelVersion>",
    );
    process.exit(1);
  }

  const bucket = await resolveBucket();
  const srcPrefix = `${MODEL_ROOT_PREFIX}/runs/${modelVersion}`;
  const latestPrefix = `${MODEL_ROOT_PREFIX}/latest`;
  await copyPrefix(bucket, srcPrefix, latestPrefix);

  const run = await findRunSummary(modelVersion);
  await saveAiModelStatus({
    enabled: true,
    latest: { ...run, modelVersion, modelStoragePrefix: srcPrefix },
    lastError: null,
  });
  console.log(`Promoted ${modelVersion} to bot/aiModel.latest`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
