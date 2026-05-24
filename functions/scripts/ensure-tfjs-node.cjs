"use strict";

/**
 * Postinstall: use native tfjs-node when possible (fast GRU training), without slowing
 * every install when the addon already loads.
 *
 * Skips when CI=true (set FORCE_TFJS_NODE_NATIVE=1 to still attempt repair).
 * On Windows, only prints a hint (install script is bash-oriented).
 */
const { spawnSync } = require("child_process");
const path = require("path");

const root = path.join(__dirname, "..");

function tryLoad() {
  try {
    require("@tensorflow/tfjs-node");
    return true;
  } catch {
    return false;
  }
}

if (tryLoad()) {
  process.exit(0);
}

if (
  process.env.CI === "true" &&
  process.env.FORCE_TFJS_NODE_NATIVE !== "1"
) {
  console.warn(
    "[functions] CI=true: skipping tfjs-node native auto-install (set FORCE_TFJS_NODE_NATIVE=1 to enable).",
  );
  process.exit(0);
}

if (process.platform === "win32") {
  console.warn(
    "[functions] @tensorflow/tfjs-node did not load. For native speed on Windows, install/build manually (see .env.example).",
  );
  process.exit(0);
}

const script = path.join(root, "scripts", "install-tfjs-node-native.sh");
const result = spawnSync("bash", [script], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});

if (result.status !== 0) {
  console.warn(
    "[functions] install-tfjs-node-native failed; GRU training falls back to pure JS (slow). " +
      "Use Python 3.8+ on PATH or run: npm run install:tfjs-node-native",
  );
}

process.exit(0);
