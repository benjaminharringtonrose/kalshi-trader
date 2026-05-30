import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ASSET_CHART_REFRESH_MS,
  ASSET_PRICE_RANGES,
  type AssetPriceRange,
} from "../components/AssetDetail/constants";
import type { AssetPricePoint } from "../components/AssetDetail/types";
import { fetchCoinbaseCandles } from "../utils/coinbaseCandles";

export function useAssetCandleSeries(
  productId: string,
  range: AssetPriceRange,
  livePrice: number | null,
) {
  const [points, setPoints] = useState<AssetPricePoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const cfg = ASSET_PRICE_RANGES.find((r) => r.key === range);
    if (!cfg) return;
    setLoading(true);
    setError(null);
    const endSec = Math.floor(Date.now() / 1000);
    const startSec = endSec - cfg.lookbackSec;
    try {
      const candles = await fetchCoinbaseCandles(
        productId,
        cfg.granularitySec,
        startSec,
        endSec,
      );
      const next: AssetPricePoint[] = candles.map((c) => ({
        epochMs: c.start * 1000,
        price: c.close,
      }));
      if (next.length < 2) {
        setError("Not enough price history");
        setPoints([]);
      } else {
        setPoints(next);
        setError(null);
      }
    } catch {
      setError("Failed to load chart");
      setPoints([]);
    } finally {
      setLoading(false);
    }
  }, [productId, range]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), ASSET_CHART_REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const displayPoints = useMemo(() => {
    if (points.length === 0) return points;
    if (livePrice == null || !Number.isFinite(livePrice) || livePrice <= 0) {
      return points;
    }
    return [...points.slice(0, -1), { epochMs: Date.now(), price: livePrice }];
  }, [points, livePrice]);

  return { points: displayPoints, loading, error, reload: load };
}
