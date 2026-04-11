/**
 * Fetch runtime config overrides from Firestore and write them to JSON.
 *
 * Source docs:
 * - bot/configOverrides — global dashboard overrides
 * - bot/configOverridesByMarket — per-market (prefix) overrides, e.g. KXBTC, KXETH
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

  const globalRef = db.collection("bot").doc("configOverrides");
  const perMarketRef = db.collection("bot").doc("configOverridesByMarket");

  const [globalSnap, perMarketSnap] = await Promise.all([
    globalRef.get(),
    perMarketRef.get(),
  ]);

  const globalOverrides = globalSnap.exists ? (globalSnap.data() ?? {}) : {};
  const perMarketRaw = perMarketSnap.exists ? (perMarketSnap.data() ?? {}) : {};

  const perMarketOverrides = perMarketRaw as Record<string, Record<string, unknown>>;

  const payload = {
    fetchedAt: new Date().toISOString(),
    projectId,
    global: {
      docPath: "bot/configOverrides",
      exists: globalSnap.exists,
      overrides: globalOverrides,
    },
    perMarket: {
      docPath: "bot/configOverridesByMarket",
      exists: perMarketSnap.exists,
      /** Keys are market prefixes (KXBTC, KXETH, …); values are override objects. */
      overrides: perMarketOverrides,
    },
    /**
     * @deprecated Same as `global.overrides` — kept for older tooling that expected top-level `overrides`.
     */
    overrides: globalOverrides,
    docPath: "bot/configOverrides",
    exists: globalSnap.exists,
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

  const globalKeyCount = Object.keys(globalOverrides).length;
  const marketPrefixes = Object.keys(perMarketOverrides);
  console.log(
    `[get:configs] Wrote ${out}\n` +
      `  global: exists=${globalSnap.exists} keys=${globalKeyCount} (bot/configOverrides)\n` +
      `  perMarket: exists=${perMarketSnap.exists} markets=${marketPrefixes.length}` +
      (marketPrefixes.length
        ? ` [${marketPrefixes.join(", ")}]`
        : "") +
      ` (bot/configOverridesByMarket)`,
  );
}

main().catch((err) => {
  console.error("[get:configs] Failed:", err);
  process.exitCode = 1;
});
