import type React from "react";
import {
  FULL_DURATION_TICK_MS,
  MAX_DURATION_MS,
  MIN_DURATION_MS,
} from "./constants";

export function isDigit(char: string): boolean {
  return /^[0-9]$/.test(char);
}

export function coerceStringValue(value: number | string): string {
  if (typeof value === "number")
    return Number.isFinite(value) ? String(value) : "--";
  return value;
}

export function alignStrings(
  prev: string,
  next: string,
): { prevChars: string[]; nextChars: string[] } {
  const maxLen = Math.max(prev.length, next.length);
  return {
    prevChars: prev.padStart(maxLen, " ").split(""),
    nextChars: next.padStart(maxLen, " ").split(""),
  };
}

export function stripIndexForDigit(digit: number): number {
  return digit + 10;
}

export function resolveStripIndex(
  currentIdx: number,
  targetDigit: number,
  preferUp: boolean,
): number {
  const baseTo = stripIndexForDigit(targetDigit);
  if (preferUp) {
    return baseTo <= currentIdx ? baseTo + 10 : baseTo;
  }
  return baseTo >= currentIdx ? baseTo - 10 : baseTo;
}

export function syncDurationAfterTick(params: {
  prevValue: string | undefined;
  nextValue: string;
  durationMs: number;
  timingRef: React.MutableRefObject<{ lastMs: number }>;
  durationRef: React.MutableRefObject<number>;
}): void {
  const { prevValue, nextValue, durationMs, timingRef, durationRef } =
    params;
  if (prevValue === nextValue) {
    return;
  }

  const now = Date.now();
  const elapsed = Math.max(1, now - timingRef.current.lastMs);
  timingRef.current.lastMs = now;
  const base = Math.max(
    MIN_DURATION_MS,
    Math.min(MAX_DURATION_MS, durationMs),
  );
  const tickRatio = Math.min(1, elapsed / FULL_DURATION_TICK_MS);
  durationRef.current = Math.max(
    MIN_DURATION_MS,
    Math.round(base * (0.58 + 0.42 * tickRatio)),
  );
}
