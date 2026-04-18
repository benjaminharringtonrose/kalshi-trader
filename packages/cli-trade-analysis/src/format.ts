/** Match `analyze-trades` `fmtMoney` / `pct` for CLI parity. */

export function fmtMoney(n: number): string {
  return n >= 0 ? `$${n.toFixed(2)}` : `-$${Math.abs(n).toFixed(2)}`;
}

export function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

/** Fixed-width for monospace tables; truncate with ellipsis. */
export function rpadCell(s: string, width: number): string {
  if (s.length <= width) return s + " ".repeat(width - s.length);
  return `${s.slice(0, Math.max(0, width - 1))}…`;
}
