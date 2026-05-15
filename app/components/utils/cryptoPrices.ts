const SYMBOL_DECIMALS: Record<string, number> = {
  XRP: 4,
  DOGE: 6,
};

export function formatPrice(price: number, symbol?: string): string {
  if (symbol && symbol in SYMBOL_DECIMALS) {
    return price.toFixed(SYMBOL_DECIMALS[symbol]);
  }
  if (price >= 100)
    return price.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  if (price >= 1) return price.toFixed(2);
  if (price >= 0.01) return price.toFixed(4);
  return price.toFixed(6);
}

export function parseStrike(title: string): number | null {
  const m = title.match(/\$([\d,]+\.?\d*)/);
  if (!m) return null;
  const val = parseFloat(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}
