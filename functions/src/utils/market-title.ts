/**
 * Title helpers shared by the trading engine, external-trade sync, and any
 * other site that turns a Kalshi `Market` into a display label.
 *
 * Kept tiny on purpose — both helpers are pure / synchronous and we want to
 * keep them callable from anywhere without pulling in heavy deps.
 */

export type MarketLikeForTitle = {
  ticker?: string;
  yes_sub_title?: string | null;
  no_sub_title?: string | null;
  title?: string | null;
};

/**
 * Early fills sometimes carry placeholder labels (`Target Price: TBD` or the
 * raw ticker) before Kalshi publishes concrete strike copy. Both engine and
 * sync code branch on this to know when to refresh from the market API.
 */
export function hasPlaceholderMarketTitle(
  ticker: string,
  title: string | null | undefined,
): boolean {
  const text = (title ?? "").trim();
  if (!text) return true;
  if (text === ticker) return true;
  if (/target\s*price\s*:\s*tbd/i.test(text)) return true;
  if (/\babove\s+tbd\b/i.test(text)) return true;
  return false;
}

/**
 * Build the canonical display label for a market.
 *
 * Preference order:
 *   1. `${yes_sub_title} / ${no_sub_title}` when both are present (trimmed)
 *   2. `title`
 *   3. The fallback ticker (caller-provided or `market.ticker`)
 */
export function marketDisplayTitle(
  market: MarketLikeForTitle,
  fallbackTicker?: string,
): string {
  const yes = (market.yes_sub_title ?? "").trim();
  const no = (market.no_sub_title ?? "").trim();
  if (yes && no) return `${yes} / ${no}`;
  const generic = (market.title ?? "").trim();
  if (generic) return generic;
  return fallbackTicker ?? market.ticker ?? "";
}
