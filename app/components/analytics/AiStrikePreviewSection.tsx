import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  ScrollView,
} from "react-native";
import { useSelector } from "react-redux";
import { httpsCallable, type HttpsCallableResult } from "firebase/functions";
import type { RootState } from "../../store/store";
import type { Signal, AiStrikePreviewResult } from "../../lib/types";
import { functions } from "../../lib/firebase";
import { parseStrike } from "../utils/cryptoPrices";
import CollapsibleSection from "./CollapsibleSection";
import HapticPressable from "../HapticPressable";

type PreviewPayload = {
  command: "ai_preview_strike";
  signal: Signal;
  strikePrice?: number;
};

export default function AiStrikePreviewSection() {
  const signals = useSelector((s: RootState) => s.signals.signals);
  const directional = useMemo(
    () =>
      signals.filter(
        (sig): sig is Signal & { side: "yes" | "no" } =>
          sig.side === "yes" || sig.side === "no",
      ),
    [signals],
  );
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [strikeOverrideText, setStrikeOverrideText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiStrikePreviewResult | null>(null);

  const selected = directional[selectedIdx] ?? null;
  const parsedTitleStrike = selected ? parseStrike(selected.title) : null;

  const runPreview = useCallback(async () => {
    if (!selected) {
      setError("No directional signal available. Wait for the bot to emit a signal.");
      setResult(null);
      return;
    }
    const raw = strikeOverrideText.trim();
    let strikePrice: number | undefined;
    if (raw.length > 0) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) {
        setError("Strike override must be a positive number (USD).");
        setResult(null);
        return;
      }
      strikePrice = n;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const fn = httpsCallable<PreviewPayload, AiStrikePreviewResult>(
        functions,
        "commandHandler",
      );
      const res: HttpsCallableResult<AiStrikePreviewResult> = await fn({
        command: "ai_preview_strike",
        signal: selected,
        strikePrice,
      });
      const data = res.data;
      if (!data || typeof data !== "object") {
        setError("Empty response from server.");
        return;
      }
      if ("ok" in data && data.ok === false) {
        setError(data.error);
        setResult(data);
        return;
      }
      setResult(data);
    } catch (e) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [selected, strikeOverrideText]);

  return (
    <CollapsibleSection
      title="AI preview @ strike (live spot)"
      defaultExpanded
    >
      <Text style={styles.hint}>
        Recomputes spot-vs-strike % from Coinbase and runs the deployed LSTM
        with your latest trade history (same path as live inference). Pick a
        signal with a YES/NO side.
      </Text>
      {directional.length === 0 ? (
        <Text style={styles.warn}>No directional signals in the feed yet.</Text>
      ) : (
        <>
          <Text style={styles.subLabel}>Signal</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipScroll}
            contentContainerStyle={styles.chipRow}
          >
            {directional.map((sig, i) => {
              const on = i === selectedIdx;
              return (
                <HapticPressable
                  key={`${sig.ticker}-${sig.detectedAt}-${i}`}
                  style={[styles.chip, on && styles.chipOn]}
                  onPress={() => {
                    setSelectedIdx(i);
                    setResult(null);
                    setError(null);
                  }}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                    {sig.ticker}
                  </Text>
                </HapticPressable>
              );
            })}
          </ScrollView>
          {selected ? (
            <Text style={styles.meta} numberOfLines={3}>
              {selected.title}
              {parsedTitleStrike != null
                ? ` · parsed $${parsedTitleStrike}`
                : ""}
              {" · "}
              {selected.side?.toUpperCase()} · edge {selected.edgePct.toFixed(1)}%
            </Text>
          ) : null}
          <Text style={styles.subLabel}>Strike override (USD, optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="Use title strike if empty"
            placeholderTextColor="#6b7280"
            keyboardType="decimal-pad"
            value={strikeOverrideText}
            onChangeText={setStrikeOverrideText}
          />
          <HapticPressable
            style={[styles.runBtn, loading && styles.runBtnDisabled]}
            onPress={runPreview}
            disabled={loading || !selected}
          >
            {loading ? (
              <ActivityIndicator color="#e5e7eb" />
            ) : (
              <Text style={styles.runBtnText}>Run model</Text>
            )}
          </HapticPressable>
        </>
      )}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {result && result.ok ? (
        <View style={styles.outBox}>
          <Text style={styles.outLine}>
            Strike ${result.strikePrice.toFixed(4)} · Spot ${result.spotPrice.toFixed(4)}{" "}
            · Δ% {result.entrySpotVsStrikePct >= 0 ? "+" : ""}
            {result.entrySpotVsStrikePct.toFixed(3)}%
          </Text>
          <Text style={styles.outLine}>
            Spot as of {result.spotFetchedAt}
          </Text>
          <Text style={styles.outLine}>
            Sequence: {result.sequenceTradesUsed} prior trades (need{" "}
            {result.sequenceLengthRequired - 1} for full window)
          </Text>
          <Text style={styles.outHead}>Prediction</Text>
          <Text style={styles.outLine}>
            p(win) {(result.prediction.aiPredWinProb * 100).toFixed(2)}% ·
            confidence {(result.prediction.aiPredConfidence * 100).toFixed(2)}% ·
            label {result.prediction.aiPredLabel.toUpperCase()}
          </Text>
          <Text style={styles.outLine}>
            Model {result.prediction.aiModelVersion}
          </Text>
          <Text style={styles.outHead}>Gate thresholds (from config)</Text>
          <Text style={styles.outLine}>
            decision threshold {result.confidenceThreshold.toFixed(3)} · band[
            {result.confidenceLowerBound.toFixed(3)},{" "}
            {result.confidenceUpperBound.toFixed(3)}]
          </Text>
        </View>
      ) : null}
    </CollapsibleSection>
  );
}

const styles = StyleSheet.create({
  hint: {
    color: "#6b7280",
    fontSize: 11,
    fontFamily: "monospace",
    marginBottom: 10,
    lineHeight: 16,
  },
  warn: {
    color: "#fbbf24",
    fontSize: 12,
    fontFamily: "monospace",
  },
  subLabel: {
    color: "#9ca3af",
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 8,
    marginBottom: 4,
  },
  chipScroll: {
    maxHeight: 40,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    paddingRight: 8,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: "#1f2937",
    borderWidth: 1,
    borderColor: "#374151",
    maxWidth: 200,
  },
  chipOn: {
    borderColor: "#60a5fa",
    backgroundColor: "#1e3a5f",
  },
  chipText: {
    color: "#9ca3af",
    fontSize: 10,
    fontFamily: "monospace",
    fontWeight: "600",
  },
  chipTextOn: {
    color: "#e5e7eb",
  },
  meta: {
    color: "#6b7280",
    fontSize: 10,
    fontFamily: "monospace",
    marginBottom: 4,
  },
  input: {
    backgroundColor: "#1f2937",
    borderWidth: 1,
    borderColor: "#374151",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: "#e5e7eb",
    fontFamily: "monospace",
    fontSize: 12,
  },
  runBtn: {
    marginTop: 12,
    backgroundColor: "#2563eb",
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: "center",
  },
  runBtnDisabled: {
    opacity: 0.6,
  },
  runBtnText: {
    color: "#fff",
    fontWeight: "700",
    fontFamily: "monospace",
    fontSize: 12,
  },
  err: {
    marginTop: 10,
    color: "#f87171",
    fontSize: 11,
    fontFamily: "monospace",
  },
  outBox: {
    marginTop: 12,
    padding: 10,
    backgroundColor: "#0f172a",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  outHead: {
    color: "#9ca3af",
    fontSize: 10,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 8,
    marginBottom: 4,
  },
  outLine: {
    color: "#d1d5db",
    fontSize: 11,
    fontFamily: "monospace",
    lineHeight: 17,
  },
});
