import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { resetConfigCacheForTests } from "../config";
import {
  buildGruTrainingConfigSnapshot,
  buildGruTrainingEnvRestore,
  listEnabledAiFeatureNames,
  normalizeLegacyAiModelEnvRestore,
} from "../gru/training/training-config-snapshot";
import { ensureDefaultDisableFeatureGroupsEnv } from "../gru/training/features";

describe("gru-training-config-snapshot", () => {
  const prevEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      "AI_MODEL_SEQUENCE_LENGTH",
      "AI_MODEL_DISABLE_FEATURE_GROUPS",
      "AI_MODEL_DISABLE_FEATURES",
    ]) {
      prevEnv[key] = process.env[key];
      delete process.env[key];
    }
    resetConfigCacheForTests();
    ensureDefaultDisableFeatureGroupsEnv();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetConfigCacheForTests();
  });

  it("captures resolved aiModel and envRestore keys", () => {
    process.env["AI_MODEL_SEQUENCE_LENGTH"] = "32";
    resetConfigCacheForTests();
    const snap = buildGruTrainingConfigSnapshot("2026-05-30T12:00:00.000Z");
    expect(snap.schemaVersion).toBe(1);
    expect(snap.aiModel.sequenceLength).toBe(32);
    expect(snap.envRestore.AI_MODEL_SEQUENCE_LENGTH).toBe("32");
    expect(snap.envRestore.AI_MODEL_DISABLE_FEATURE_GROUPS).toBe("");
    expect(snap.envRestore.AI_MODEL_DISABLE_FEATURES).toBe("");
    expect(snap.featureToggles.enabledFeatureNames.length).toBeGreaterThan(0);
    expect(snap.featureToggles.enabledFeatureNames).toEqual(
      listEnabledAiFeatureNames(),
    );
  });

  it("envRestore round-trips feature toggles", () => {
    const snap = buildGruTrainingConfigSnapshot();
    const restored = buildGruTrainingEnvRestore(snap.aiModel, snap.featureToggles);
    expect(restored.AI_MODEL_DISABLE_FEATURES).toBe(
      snap.featureToggles.disableFeatures,
    );
  });

  it("normalizeLegacyAiModelEnvRestore maps deprecated env keys", () => {
    const normalized = normalizeLegacyAiModelEnvRestore({
      AI_MODEL_BLOCK_IN_BAND_LOSSES: "true",
      AI_MODEL_TRAIN_IN_BAND_ONLY: "false",
    });
    expect(normalized.AI_MODEL_BLOCK_PREDICTED_LOSSES).toBe("true");
    expect(normalized.AI_MODEL_TRAIN_PRED_WIN_ONLY).toBe("false");
    expect(normalized.AI_MODEL_BLOCK_IN_BAND_LOSSES).toBe("true");
  });

  it("normalizeLegacyAiModelEnvRestore prefers canonical keys", () => {
    const normalized = normalizeLegacyAiModelEnvRestore({
      AI_MODEL_BLOCK_PREDICTED_LOSSES: "false",
      AI_MODEL_BLOCK_IN_BAND_LOSSES: "true",
    });
    expect(normalized.AI_MODEL_BLOCK_PREDICTED_LOSSES).toBe("false");
  });
});
