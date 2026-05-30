import type { CoinbaseGranularitySec } from "../../utils/coinbaseCandles";

export type AssetPriceRange = "1h" | "6h" | "24h" | "7d";

export const ASSET_PRICE_RANGES: {
  key: AssetPriceRange;
  label: string;
  granularitySec: CoinbaseGranularitySec;
  lookbackSec: number;
}[] = [
  { key: "1h", label: "1H", granularitySec: 60, lookbackSec: 3_600 },
  { key: "6h", label: "6H", granularitySec: 300, lookbackSec: 6 * 3_600 },
  { key: "24h", label: "24H", granularitySec: 300, lookbackSec: 24 * 3_600 },
  { key: "7d", label: "7D", granularitySec: 3_600, lookbackSec: 7 * 86_400 },
];

export const ASSET_CHART_HEIGHT = 200;
export const ASSET_CHART_Y_AXIS_WIDTH = 56;
export const ASSET_CHART_REFRESH_MS = 60_000;
