import type { CliPrintModel } from "@kalshi/cli-trade-analysis";

/** Report order = CLI / table order; metrics = resort by column. */
export type ReportOrderSort = "report" | "trades" | "pnl" | "winRate";

export type EntryDateSort = "date" | "trades" | "pnl" | "winRate";

export type DayOfWeekSort = "day" | "trades" | "pnl" | "winRate";

export type AssetPrefixWindow = "allTime" | "last14";

export type SettledSummary = NonNullable<CliPrintModel["settled"]>;
