const SIX_DECIMAL_SYMBOLS = new Set(["XRP", "DOGE"]);

export function formatPrice(price: number, symbol?: string): string {
  if (symbol && SIX_DECIMAL_SYMBOLS.has(symbol)) return price.toFixed(6);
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
