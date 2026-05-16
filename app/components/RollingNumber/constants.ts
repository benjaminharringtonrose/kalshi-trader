/** Three 0–9 cycles so we can always roll up or down without jumping. */
export const DIGIT_STRIP = Array.from({ length: 30 }, (_, i) => String(i % 10));

export const MIN_DURATION_MS = 160;
export const MAX_DURATION_MS = 520;
/** Tick intervals below this use a shortened (but not rushed) roll. */
export const FULL_DURATION_TICK_MS = 320;
