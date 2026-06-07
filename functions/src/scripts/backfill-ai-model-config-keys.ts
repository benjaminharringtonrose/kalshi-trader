/**
 * Migrate deprecated AI gate override keys in Firestore to `aiModelBlockPredictedLosses`.
 *
 * Copies `aiModelBlockInBandLosses` or `aiModelEnabled` → `aiModelBlockPredictedLosses`
 * when the new key is missing, then deletes the legacy fields from:
 *   - bot/configOverrides
 *   - bot/config (projected runtime mirror)
 *
 * Run (dry-run default):
 *   cd functions && npm run backfill:ai-model-config-keys
 *
 * Apply:
 *   cd functions && npm run backfill:ai-model-config-keys -- --apply
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";
const LEGACY_BLOCK_KEYS = ["aiModelBlockInBandLosses", "aiModelEnabled"] as const;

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

function legacyBlockValue(
  data: Record<string, unknown>,
): boolean | undefined {
  for (const key of LEGACY_BLOCK_KEYS) {
    const v = data[key];
    if (typeof v === "boolean") return v;
  }
  return undefined;
}

function hasLegacyBlockKeys(data: Record<string, unknown>): boolean {
  return LEGACY_BLOCK_KEYS.some((k) => data[k] !== undefined);
}

function buildOverridesPatch(
  data: Record<string, unknown>,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  const FieldValue = admin.firestore.FieldValue;

  if (
    data["aiModelBlockPredictedLosses"] === undefined &&
    legacyBlockValue(data) !== undefined
  ) {
    patch["aiModelBlockPredictedLosses"] = legacyBlockValue(data);
  }

  for (const key of LEGACY_BLOCK_KEYS) {
    if (data[key] !== undefined) {
      patch[key] = FieldValue.delete();
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const projectId = initAdmin();
  const db = admin.firestore();

  console.log(
    `[backfill:ai-model-config-keys] project=${projectId} mode=${apply ? "apply" : "dry-run"}`,
  );

  const overridesRef = db.collection("bot").doc("configOverrides");
  const configRef = db.collection("bot").doc("config");

  const [overridesSnap, configSnap] = await Promise.all([
    overridesRef.get(),
    configRef.get(),
  ]);

  const overridesData = overridesSnap.exists
    ? (overridesSnap.data() as Record<string, unknown>)
    : {};
  const configData = configSnap.exists
    ? (configSnap.data() as Record<string, unknown>)
    : {};

  const overridesPatch = buildOverridesPatch(overridesData);
  const configPatch = buildOverridesPatch(configData);

  if (!overridesPatch && !configPatch) {
    console.log("[backfill:ai-model-config-keys] No legacy keys found. Nothing to do.");
    return;
  }

  if (overridesPatch) {
    console.log(
      `[backfill:ai-model-config-keys] bot/configOverrides patch:`,
      JSON.stringify(overridesPatch, (_, v) =>
        v && typeof v === "object" && "constructor" in v ? "[FieldValue.delete]" : v,
      ),
    );
    if (hasLegacyBlockKeys(overridesData)) {
      console.log(
        `[backfill:ai-model-config-keys]   legacy values: ${LEGACY_BLOCK_KEYS.map(
          (k) => `${k}=${String(overridesData[k])}`,
        )
          .filter((s) => !s.endsWith("=undefined"))
          .join(", ")}`,
      );
    }
  }

  if (configPatch) {
    console.log(
      `[backfill:ai-model-config-keys] bot/config patch:`,
      JSON.stringify(configPatch, (_, v) =>
        v && typeof v === "object" && "constructor" in v ? "[FieldValue.delete]" : v,
      ),
    );
  }

  if (!apply) {
    console.log(
      "[backfill:ai-model-config-keys] Dry run only. Re-run with --apply to write.",
    );
    return;
  }

  if (overridesPatch) {
    await overridesRef.set(overridesPatch, { merge: true });
  }
  if (configPatch) {
    await configRef.set(configPatch, { merge: true });
  }

  console.log("[backfill:ai-model-config-keys] Done.");
}

main().catch((err) => {
  console.error("[backfill:ai-model-config-keys] Failed:", err);
  process.exitCode = 1;
});
