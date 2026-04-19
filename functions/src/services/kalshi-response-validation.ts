import type {
  GetMarketOrderbookResponse,
  GetMarketResponse,
  GetMarketsResponse,
  Market,
} from "kalshi-typescript";

export class KalshiResponseValidationError extends Error {
  constructor(
    message: string,
    public readonly path: string,
    options?: { cause?: unknown },
  ) {
    super(`${path}: ${message}`, options);
    this.name = "KalshiResponseValidationError";
  }
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw new KalshiResponseValidationError(
      `expected string, got ${typeof value}`,
      path,
    );
  }
  return value;
}

function requireObject(
  value: unknown,
  path: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new KalshiResponseValidationError("expected non-null object", path);
  }
  return value as Record<string, unknown>;
}

function requireOrderbookSide(
  levels: unknown,
  path: string,
): Array<Array<string>> {
  if (!Array.isArray(levels)) {
    throw new KalshiResponseValidationError("expected array", path);
  }
  return levels.map((row, i) => {
    const rowPath = `${path}[${i}]`;
    if (!Array.isArray(row)) {
      throw new KalshiResponseValidationError("expected row array", rowPath);
    }
    if (row.length !== 2) {
      throw new KalshiResponseValidationError(
        `expected 2 columns [price, count], got length ${row.length}`,
        rowPath,
      );
    }
    requireString(row[0], `${rowPath}[0]`);
    requireString(row[1], `${rowPath}[1]`);
    return [row[0] as string, row[1] as string];
  });
}

export function assertMarketForApi(value: unknown, path: string): Market {
  const m = requireObject(value, path);
  requireString(m.ticker, `${path}.ticker`);
  requireString(m.event_ticker, `${path}.event_ticker`);
  requireString(m.market_type, `${path}.market_type`);
  requireString(m.close_time, `${path}.close_time`);
  requireString(m.notional_value_dollars, `${path}.notional_value_dollars`);
  requireString(m.volume_fp, `${path}.volume_fp`);
  requireString(m.yes_sub_title, `${path}.yes_sub_title`);
  requireString(m.no_sub_title, `${path}.no_sub_title`);
  requireString(m.status, `${path}.status`);
  if (
    m.result !== undefined &&
    m.result !== null &&
    typeof m.result !== "string"
  ) {
    throw new KalshiResponseValidationError(
      "expected string result when present",
      `${path}.result`,
    );
  }
  return value as Market;
}

export function validateGetMarketsResponse(
  data: unknown,
): GetMarketsResponse {
  const root = requireObject(data, "getMarkets");
  if (!("markets" in root)) {
    throw new KalshiResponseValidationError("missing markets", "getMarkets");
  }
  const rawMarkets = root.markets;
  if (!Array.isArray(rawMarkets)) {
    throw new KalshiResponseValidationError(
      "markets must be an array",
      "getMarkets.markets",
    );
  }
  const markets = rawMarkets.map((m, i) =>
    assertMarketForApi(m, `getMarkets.markets[${i}]`),
  );
  const cursor =
    root.cursor === undefined || root.cursor === null
      ? ""
      : requireString(root.cursor, "getMarkets.cursor");
  return { markets, cursor };
}

export function validateGetMarketOrderbookResponse(
  data: unknown,
): GetMarketOrderbookResponse {
  const root = requireObject(data, "getMarketOrderbook");
  if (!("orderbook_fp" in root)) {
    throw new KalshiResponseValidationError(
      "missing orderbook_fp",
      "getMarketOrderbook",
    );
  }
  const fp = requireObject(
    root.orderbook_fp,
    "getMarketOrderbook.orderbook_fp",
  );
  if (!("yes_dollars" in fp) || !("no_dollars" in fp)) {
    throw new KalshiResponseValidationError(
      "orderbook_fp must include yes_dollars and no_dollars",
      "getMarketOrderbook.orderbook_fp",
    );
  }
  return {
    orderbook_fp: {
      yes_dollars: requireOrderbookSide(
        fp.yes_dollars,
        "getMarketOrderbook.orderbook_fp.yes_dollars",
      ),
      no_dollars: requireOrderbookSide(
        fp.no_dollars,
        "getMarketOrderbook.orderbook_fp.no_dollars",
      ),
    },
  };
}

export function validateGetMarketResponse(
  data: unknown,
): GetMarketResponse {
  const root = requireObject(data, "getMarket");
  if (!("market" in root)) {
    throw new KalshiResponseValidationError("missing market", "getMarket");
  }
  const market = assertMarketForApi(root.market, "getMarket.market");
  return { market };
}
