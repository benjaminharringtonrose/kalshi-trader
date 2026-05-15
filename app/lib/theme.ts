/**
 * App-wide sleek dark theme: black screens, layered panels/cards, hairline borders.
 */
export const theme = {
  screen: "#000000",
  panel: "#0a0d12",
  card: "#12151c",
  cardActive: "#141a26",
  cardInset: "#080a0f",
  cardSubtle: "#0e1118",
  border: "rgba(255, 255, 255, 0.06)",
  borderStrong: "rgba(255, 255, 255, 0.1)",
  borderDivider: "rgba(255, 255, 255, 0.08)",
  borderActive: "rgba(129, 140, 248, 0.5)",
  accent: "#a5b4fc",
  accentDim: "#818cf8",
  accentBright: "#60a5fa",
  accentMutedBg: "rgba(129, 140, 248, 0.16)",
  accentMutedBgAlt: "rgba(165, 180, 252, 0.14)",
  stickyScrim: "rgba(0, 0, 0, 0.72)",
  stickyFadeMid: "rgba(0, 0, 0, 0.25)",
  stickyFadeEnd: "rgba(0, 0, 0, 0)",
  tabBarWeb: "rgba(10, 13, 18, 0.92)",
  chartAxis: "#1e2430",
  chartRule: "rgba(255, 255, 255, 0.06)",
  progressTrack: "#1e2430",
  radiusPanel: 10,
  radiusCard: 8,
} as const;
