import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { resetConfigCacheForTests } from "../config";
import {
  buildGruTrainingConfigSnapshot,
  buildGruTrainingEnvRestore,
  listEnabledAiFeatureNames,
} from "../ml/gru-training-config-snapshot";
import { ensureDefaultDisableFeatureGroupsEnv } from "../ml/gru-features";

describe("gru-training-config-snapshot", () => {
  const prevEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      "AI_MODEL_SEQUENCE_LENGTH",
      "AI_MODEL_DISABLE_FEATURE_GROUPS",
      "AI_MODEL_DISABLE_FEATURES",
    ]) {
      prevEnv[key] = process.env[key];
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
    expect(snap.envRestore.AI_MODEL_DISABLE_FEATURE_GROUPS).toBeTruthy();
    expect(snap.featureToggles.enabledFeatureNames.length).toBeGreaterThan(0);
    expect(snap.featureToggles.enabledFeatureNames).toEqual(
      listEnabledAiFeatureNames(),
    );
    expect(snap.featureToggles.enabledFeatureNames).not.toContain("edgePct");
    expect(snap.featureToggles.enabledFeatureNames).not.toContain(
      "isStrategyMomentum",
    );
    expect(snap.featureToggles.enabledFeatureNames).not.toContain("isTopUp");
  });

  it("envRestore round-trips feature toggles", () => {
    const snap = buildGruTrainingConfigSnapshot();
    const restored = buildGruTrainingEnvRestore(snap.aiModel, snap.featureToggles);
    expect(restored.AI_MODEL_DISABLE_FEATURES).toBe(
      snap.featureToggles.disableFeatures,
    );
  });
});
