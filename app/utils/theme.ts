/**
 * App-wide sleek dark theme: black screens, layered panels/cards, hairline borders,
 * plus semantic text and status colors (avoid scattering hex across components).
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
  accentBorderStrong: "rgba(165, 180, 252, 0.35)",
  accentBorderLeft: "rgba(129, 140, 248, 0.45)",
  stickyScrim: "rgba(0, 0, 0, 0.72)",
  stickyFadeMid: "rgba(0, 0, 0, 0.25)",
  stickyFadeEnd: "rgba(0, 0, 0, 0)",
  tabBarWeb: "rgba(10, 13, 18, 0.92)",
  tabBarInactive: "#94a3b8",
  tabBarIconBubble: "rgba(165, 180, 252, 0.2)",
  chartAxis: "#1e2430",
  chartRule: "rgba(255, 255, 255, 0.06)",
  progressTrack: "#1e2430",
  radiusPanel: 10,
  radiusCard: 8,

  transparent: "transparent",
  shadow: "#000000",

  /** Primary body / headline on dark */
  textPrimary: "#e5e7eb",
  textSecondary: "#d1d5db",
  textMuted: "#9ca3af",
  textSubtle: "#6b7280",
  textFaint: "#4b5563",
  textDark: "#374151",
  textOnElevated: "#f1f5f9",
  textWhite: "#ffffff",
  textSlate500: "#64748b",
  textSlate400: "#94a3b8",
  textSlate300: "#cbd5e1",
  textIndigo200: "#c7d2fe",
  textOnLight: "#1e293b",

  /** Muted forest greens — sage with more depth (charts, P&L, badges). */
  success: "#4fa872",
  successMuted: "#6a9f86",
  successDark: "#3d8562",
  successEmphasisBg: "#122a1f",
  successEmphasisText: "#7db89a",
  successBorderMuted: "rgba(79, 168, 114, 0.45)",
  successMutedBg: "rgba(79, 168, 114, 0.1)",
  successBorderSoft: "rgba(79, 168, 114, 0.22)",

  /** Muted reds — slightly deeper than red-400. */
  error: "#dc6b6b",
  errorSoft: "#e88a8a",
  errorMutedBg: "rgba(220, 107, 107, 0.1)",
  errorBorderSoft: "rgba(220, 107, 107, 0.22)",

  warning: "#f59e0b",
  warningBright: "#fbbf24",
  warningMutedBg: "rgba(245, 158, 11, 0.1)",

  info: "#3b82f6",
  purple: "#8b5cf6",

  /** Toast / banner surfaces */
  toastSuccessBg: "#0f241c",
  toastSuccessBorder: "#4fa872",
  toastErrorBg: "#2a1212",
  toastErrorBorder: "#dc6b6b",

  overlayMedium: "rgba(0, 0, 0, 0.55)",
  overlayHeavy: "rgba(0, 0, 0, 0.85)",

  /** Controls dashboard light panels & pads */
  controlPad: "#334155",
  controlLightSurface: "#f1f5f9",
  controlLightSurfaceAlt: "#f8fafc",
  controlDarkInset: "#1e293b",
  toastWebShadow: "0 4px 12px rgba(0,0,0,0.35)",
} as const;

export type AppTheme = typeof theme;
