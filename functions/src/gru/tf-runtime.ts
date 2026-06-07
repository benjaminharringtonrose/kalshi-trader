import type * as TfJs from "@tensorflow/tfjs";

let cachedTf: typeof TfJs | null = null;
let cachedBackend: "tfjs-node" | "tfjs" | null = null;

export async function loadTensorflow(): Promise<{
  tf: typeof TfJs;
  backend: "tfjs-node" | "tfjs";
}> {
  if (cachedTf && cachedBackend) {
    return { tf: cachedTf, backend: cachedBackend };
  }
  try {
    // Optional native binding (faster); may be unavailable on some Node runtimes.
    const tfNode = require("@tensorflow/tfjs-node") as typeof TfJs;
    cachedTf = tfNode;
    cachedBackend = "tfjs-node";
    return { tf: tfNode, backend: "tfjs-node" };
  } catch {
    const tf = await import("@tensorflow/tfjs");
    cachedTf = tf;
    cachedBackend = "tfjs";
    return { tf, backend: "tfjs" };
  }
}
