export interface OrderbookLevel {
  price: number;
  count: number;
}

export interface ParsedOrderbook {
  yesBids: OrderbookLevel[];
  noBids: OrderbookLevel[];
  bestYesBid: OrderbookLevel | null;
  bestNoBid: OrderbookLevel | null;
}

export interface ScannedMarket {
  ticker: string;
  title: string;
  volume: number;
  closeTs: number;
  bestYesBid: number;
  bestNoBid: number;
  impliedYesAsk: number;
  impliedNoAsk: number;
  rawCost: number;
  edgePct: number;
  hasSignal: boolean;
}
