/** 15m crypto tickers: KXBTC15M-26MAY241100-00 → "May 24, 11:00AM - BTC" */
const INTRADAY_TICKER_RE =
  /^KX([A-Z]+)\d+[Mm]-\d{2}([A-Z]{3})(\d{2})(\d{2})(\d{2})-/i;

const MONTH_NAMES: Record<string, string> = {
  JAN: "Jan",
  FEB: "Feb",
  MAR: "Mar",
  APR: "Apr",
  MAY: "May",
  JUN: "Jun",
  JUL: "Jul",
  AUG: "Aug",
  SEP: "Sep",
  OCT: "Oct",
  NOV: "Nov",
  DEC: "Dec",
};

function formatTime12(hour24: number, minute: number): string {
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const mm = String(minute).padStart(2, "0");
  return `${hour12}:${mm}${period}`;
}

export function formatKalshiTickerLabel(ticker: string): string {
  const m = INTRADAY_TICKER_RE.exec(ticker);
  if (!m) return ticker;

  const symbol = m[1];
  const monthKey = m[2].toUpperCase();
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const month = MONTH_NAMES[monthKey];
  if (
    !month ||
    !Number.isFinite(day) ||
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return ticker;
  }

  return `${month} ${day}, ${formatTime12(hour, minute)} - ${symbol}`;
}
