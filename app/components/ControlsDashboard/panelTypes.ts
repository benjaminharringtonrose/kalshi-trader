export type SectionKey =
  | "cashLimits"
  | "lossStreak"
  | "aiModel"
  | "positionLimits"
  | "timeWindows"
  | "disabledHours"
  | "entryGuards"
  | "impliedAsk"
  | "positionSizing"
  | "highEdgeDefer"
  | "scanMarkets"
  | "positionRules"
  | "topUp"
  | "stopLoss"
  | "earlyTp"
  | "earlyCl";

export type DashboardScope =
  | "global"
  | "KXBTC"
  | "KXETH"
  | "KXSOL"
  | "KXXRP"
  | "KXDOGE"
  | "KXBNB"
  | "KXHYPE";

export const DASHBOARD_SCOPE_OPTIONS: Array<{
  scope: DashboardScope;
  label: string;
}> = [
  { scope: "global", label: "GLOBAL" },
  { scope: "KXBTC", label: "BTC" },
  { scope: "KXETH", label: "ETH" },
  { scope: "KXSOL", label: "SOL" },
  { scope: "KXXRP", label: "XRP" },
  { scope: "KXDOGE", label: "DOGE" },
  { scope: "KXBNB", label: "BNB" },
  { scope: "KXHYPE", label: "HYPE" },
];

export const INITIAL_SECTIONS_OPEN: Record<SectionKey, boolean> = {
  cashLimits: false,
  lossStreak: false,
  aiModel: false,
  positionLimits: false,
  timeWindows: false,
  disabledHours: false,
  entryGuards: false,
  impliedAsk: false,
  positionSizing: false,
  highEdgeDefer: false,
  scanMarkets: false,
  positionRules: false,
  topUp: false,
  stopLoss: false,
  earlyTp: false,
  earlyCl: false,
};
