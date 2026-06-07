import { promises as fs } from "fs";
import * as path from "path";
import {
  TABULAR_BASELINE_DIR,
  trainTabularBaseline,
} from "../gru/evaluation/tabular-baseline";

async function main(): Promise<void> {
  const artifact = await trainTabularBaseline();
  await fs.mkdir(TABULAR_BASELINE_DIR, { recursive: true });
  await fs.writeFile(
    path.join(TABULAR_BASELINE_DIR, "latest.json"),
    JSON.stringify({ modelVersion: artifact.modelVersion }, null, 2),
  );
  console.log("Tabular baseline saved:", artifact.modelVersion);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
