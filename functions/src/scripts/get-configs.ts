/**
 * Fetch runtime config overrides from Firestore and write them to JSON.
 *
 * Source doc:
 * - bot/configOverrides
 *
 * Auth:
 * - GOOGLE_APPLICATION_CREDENTIALS, or
 * - functions/service-account.json, or
 * - ADC fallback.
 *
 * Output:
 * - functions/reports/config-overrides.json (default)
 * - override with CONFIG_OVERRIDES_OUT (absolute or relative path)
 *
 * Run:
 *   cd functions && npm run get:configs
 */

import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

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
  const override = process.env["CONFIG_OVERRIDES_OUT"]?.trim();
  if (!override) {
    return path.resolve(process.cwd(), "reports", "config-overrides.json");
  }
  return path.isAbsolute(override)
    ? override
    : path.resolve(process.cwd(), override);
}

async function main(): Promise<void> {
  const projectId = initAdmin();
  const db = admin.firestore();
  const out = outputPath();

  const snap = await db.collection("bot").doc("configOverrides").get();
  const overrides = snap.exists ? (snap.data() ?? {}) : {};

  const payload = {
    fetchedAt: new Date().toISOString(),
    projectId,
    docPath: "bot/configOverrides",
    exists: snap.exists,
    overrides,
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  console.log(
    `[get:configs] Wrote ${out} (exists=${payload.exists}, keys=${Object.keys(overrides).length})`,
  );
}

main().catch((err) => {
  console.error("[get:configs] Failed:", err);
  process.exitCode = 1;
});

