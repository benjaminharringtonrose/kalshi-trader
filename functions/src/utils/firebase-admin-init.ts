import * as fs from "fs";
import * as path from "path";
import * as admin from "firebase-admin";

const DEFAULT_PROJECT = "kalshi-trader-1476b";

function defaultServiceAccountPath(): string {
  return path.resolve(__dirname, "..", "..", "service-account.json");
}

function resolveProjectId(
  keyPath: string | null,
  envProject: string | undefined,
): string {
  if (!keyPath) return envProject ?? DEFAULT_PROJECT;
  try {
    const raw = JSON.parse(fs.readFileSync(keyPath, "utf8")) as {
      project_id?: string;
    };
    return envProject ?? raw.project_id ?? DEFAULT_PROJECT;
  } catch {
    return envProject ?? DEFAULT_PROJECT;
  }
}

function resolveStorageBucket(projectId: string): string {
  return (
    process.env["FIREBASE_STORAGE_BUCKET"] ??
    process.env["GCLOUD_STORAGE_BUCKET"] ??
    process.env["STORAGE_BUCKET"] ??
    `${projectId}.appspot.com`
  );
}

/** Initializes Firebase Admin for both cloud runtime and local scripts. */
export function ensureAdminApp(): string {
  if (admin.apps.length > 0) {
    return admin.app().options.projectId ?? DEFAULT_PROJECT;
  }
  const envProject =
    process.env["GCLOUD_PROJECT"] ??
    process.env["GOOGLE_CLOUD_PROJECT"] ??
    process.env["FIREBASE_PROJECT"];

  const keyFromEnv = process.env["GOOGLE_APPLICATION_CREDENTIALS"];
  const keyLocal = defaultServiceAccountPath();
  const keyPath =
    keyFromEnv && fs.existsSync(keyFromEnv)
      ? keyFromEnv
      : fs.existsSync(keyLocal)
        ? keyLocal
        : null;

  const projectId = resolveProjectId(keyPath, envProject);
  const storageBucket = resolveStorageBucket(projectId);
  if (keyPath) {
    admin.initializeApp({
      credential: admin.credential.cert(keyPath),
      projectId,
      storageBucket,
    });
  } else {
    admin.initializeApp({ projectId, storageBucket });
  }
  return projectId;
}
