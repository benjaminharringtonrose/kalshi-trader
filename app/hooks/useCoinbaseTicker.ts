import { useCallback, useEffect, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useDispatch } from "react-redux";
import {
  updateTicker,
  setConnected,
  setTickerRsi,
  setTickerMomentum5m,
  setSparkline,
  type TickerData,
} from "../store/cryptoPricesSlice";
import {
  appendSparklineSample,
  seedSparklineFromCandles,
  sparklinePrices,
  upsertSparklineMinute,
  type SparklineSample,
} from "../utils/sparklineHistory";
import { LIVE_COINBASE_PRODUCT_IDS } from "../utils/liveCryptoAssets";
import {
  type CandleClose,
  computeRsiFromCloses,
  computeSpotMomentum5mPct,
  fetchCoinbase1mCandles,
  seedCandleBuffer,
  upsertCandleBuffer,
  upsertLiveMinuteClose,
} from "../utils/coinbaseRsi";

const WS_URL = "wss://ws-feed.exchange.coinbase.com";

const MAX_RECONNECT_MS = 30_000;
/** Min ms between ticker Redux updates per product (WS can fire many times per second). */
const TICKER_PUBLISH_MIN_MS = 150;
/** Min ms between spot-metric Redux updates per product (RSI / 5m momentum). */
const SPOT_METRICS_PUBLISH_MIN_MS = 250;
/** Min ms between sparkline Redux updates per product (SVG redraw cost). */
const SPARKLINE_PUBLISH_MIN_MS = 1_000;
/** Re-sync 1m history from REST in case WS candles lag (web CORS may skip REST). */
const REST_CANDLE_REFRESH_MS = 120_000;
/** 1m bars to seed ~30m sparkline + RSI buffer on connect / refresh. */
const SPARKLINE_CANDLE_FETCH_COUNT = 35;

function appIsActive(state: AppStateStatus): boolean {
  return state === "active";
}

export function useCoinbaseTicker() {
  const dispatch = useDispatch();
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectDelay = useRef(1_000);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const restRefreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const streamingRef = useRef(false);
  const candleBuffers = useRef<Record<string, CandleClose[]>>({});
  const sparklineBuffers = useRef<Record<string, SparklineSample[]>>({});
  const lastSpotMetricsPublishMs = useRef<Record<string, number>>({});
  const lastTickerPublishMs = useRef<Record<string, number>>({});
  const lastSparklinePublishMs = useRef<Record<string, number>>({});
  const pendingTickerByProductId = useRef<Record<string, TickerData>>({});
  const tickerFlushTimerByProductId = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});

  const stopStreaming = useCallback(() => {
    if (!streamingRef.current) return;
    streamingRef.current = false;

    if (reconnectTimeoutRef.current != null) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    if (restRefreshIntervalRef.current != null) {
      clearInterval(restRefreshIntervalRef.current);
      restRefreshIntervalRef.current = null;
    }
    for (const timer of Object.values(tickerFlushTimerByProductId.current)) {
      clearTimeout(timer);
    }
    tickerFlushTimerByProductId.current = {};
    pendingTickerByProductId.current = {};

    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }

    dispatch(setConnected(false));
  }, [dispatch]);

  const startStreaming = useCallback(() => {
    if (streamingRef.current) return;
    streamingRef.current = true;
    reconnectDelay.current = 1_000;

    function publishSpotMetrics(productId: string) {
      const buffer = candleBuffers.current[productId];
      if (!buffer || buffer.length < 2) return;
      const rsi = computeRsiFromCloses(buffer);
      if (Number.isFinite(rsi)) {
        dispatch(setTickerRsi({ productId, rsi }));
      }
      const momentum5mPct = computeSpotMomentum5mPct(buffer);
      if (momentum5mPct != null && Number.isFinite(momentum5mPct)) {
        dispatch(setTickerMomentum5m({ productId, momentum5mPct }));
      }
    }

    function publishSpotMetricsThrottled(productId: string, force = false) {
      const now = Date.now();
      const last = lastSpotMetricsPublishMs.current[productId] ?? 0;
      if (!force && now - last < SPOT_METRICS_PUBLISH_MIN_MS) return;
      lastSpotMetricsPublishMs.current[productId] = now;
      publishSpotMetrics(productId);
      publishSparklineThrottled(productId, force);
    }

    function publishSparklineThrottled(productId: string, force = false) {
      const now = Date.now();
      const last = lastSparklinePublishMs.current[productId] ?? 0;
      if (!force && now - last < SPARKLINE_PUBLISH_MIN_MS) return;
      lastSparklinePublishMs.current[productId] = now;
      publishSparkline(productId);
    }

    function clearTickerFlush(productId: string) {
      const timer = tickerFlushTimerByProductId.current[productId];
      if (timer) {
        clearTimeout(timer);
        delete tickerFlushTimerByProductId.current[productId];
      }
    }

    function scheduleTickerFlush(productId: string) {
      if (tickerFlushTimerByProductId.current[productId]) return;
      const last = lastTickerPublishMs.current[productId] ?? 0;
      const delay = Math.max(0, TICKER_PUBLISH_MIN_MS - (Date.now() - last));
      tickerFlushTimerByProductId.current[productId] = setTimeout(() => {
        delete tickerFlushTimerByProductId.current[productId];
        publishTicker(productId, true);
      }, delay);
    }

    function publishTicker(productId: string, force = false) {
      const pending = pendingTickerByProductId.current[productId];
      if (!pending) return;
      const now = Date.now();
      const last = lastTickerPublishMs.current[productId] ?? 0;
      if (!force && now - last < TICKER_PUBLISH_MIN_MS) {
        scheduleTickerFlush(productId);
        return;
      }
      lastTickerPublishMs.current[productId] = now;
      clearTickerFlush(productId);
      dispatch(updateTicker({ productId, data: pending }));
    }

    function publishSparkline(productId: string) {
      const samples = sparklineBuffers.current[productId];
      if (!samples || samples.length < 2) return;
      dispatch(setSparkline({ productId, prices: sparklinePrices(samples) }));
    }

    function appendSparklinePrice(productId: string, price: number) {
      const prev = sparklineBuffers.current[productId] ?? [];
      sparklineBuffers.current[productId] = appendSparklineSample(prev, price);
    }

    function applyLivePriceToSpotMetrics(productId: string, price: number) {
      const buffer = candleBuffers.current[productId];
      if (!buffer || buffer.length < 2) return;
      candleBuffers.current[productId] = upsertLiveMinuteClose(buffer, price);
      publishSpotMetricsThrottled(productId);
    }

    async function bootstrapCandlesFromRest() {
      if (!streamingRef.current) return;
      await Promise.all(
        LIVE_COINBASE_PRODUCT_IDS.map(async (productId) => {
          try {
            const candles = await fetchCoinbase1mCandles(
              productId,
              SPARKLINE_CANDLE_FETCH_COUNT,
            );
            if (!streamingRef.current || candles.length < 2) return;
            candleBuffers.current[productId] = seedCandleBuffer(candles);
            sparklineBuffers.current[productId] =
              seedSparklineFromCandles(candles);
            publishSpotMetricsThrottled(productId, true);
          } catch {
            // REST may fail on web (CORS); WS candles backfill over time.
          }
        }),
      );
    }

    function connect() {
      if (!streamingRef.current) return;

      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!streamingRef.current) {
          ws.close();
          return;
        }
        reconnectDelay.current = 1_000;
        dispatch(setConnected(true));

        ws.send(
          JSON.stringify({
            type: "subscribe",
            product_ids: LIVE_COINBASE_PRODUCT_IDS,
            channels: ["ticker", "candles"],
            granularity: 60,
          }),
        );

        void bootstrapCandlesFromRest();
      };

      ws.onmessage = (event) => {
        if (!streamingRef.current) return;
        try {
          const msg = JSON.parse(
            typeof event.data === "string" ? event.data : "",
          );

          if (msg.type === "candle" && msg.product_id) {
            const close = parseFloat(msg.close);
            const time = parseInt(String(msg.time), 10);
            if (
              !Number.isFinite(close) ||
              close <= 0 ||
              !Number.isFinite(time)
            ) {
              return;
            }
            const productId = msg.product_id as string;
            const prev = candleBuffers.current[productId] ?? [];
            candleBuffers.current[productId] = upsertCandleBuffer(prev, {
              start: time,
              close,
            });
            const sparkPrev = sparklineBuffers.current[productId] ?? [];
            sparklineBuffers.current[productId] = upsertSparklineMinute(
              sparkPrev,
              time * 1000,
              close,
            );
            publishSpotMetricsThrottled(productId, true);
            return;
          }

          if (msg.type !== "ticker" || !msg.product_id) return;

          const productId = msg.product_id as string;
          const price = parseFloat(msg.price);
          const open24h = parseFloat(msg.open_24h);
          if (!Number.isFinite(price) || price <= 0) return;

          pendingTickerByProductId.current[productId] = {
            price,
            open24h,
            high24h: parseFloat(msg.high_24h) || 0,
            low24h: parseFloat(msg.low_24h) || 0,
            volume24h: parseFloat(msg.volume_24h) || 0,
            changePct: open24h > 0 ? ((price - open24h) / open24h) * 100 : 0,
            lastUpdated: Date.now(),
          };
          publishTicker(productId);
          appendSparklinePrice(productId, price);
          applyLivePriceToSpotMetrics(productId, price);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (!streamingRef.current) return;
        dispatch(setConnected(false));
        const delay = reconnectDelay.current;
        reconnectDelay.current = Math.min(delay * 2, MAX_RECONNECT_MS);
        reconnectTimeoutRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    restRefreshIntervalRef.current = setInterval(() => {
      void bootstrapCandlesFromRest();
    }, REST_CANDLE_REFRESH_MS);
  }, [dispatch]);

  useEffect(() => {
    const syncToAppState = (state: AppStateStatus) => {
      if (appIsActive(state)) {
        startStreaming();
      } else {
        stopStreaming();
      }
    };

    syncToAppState(AppState.currentState);
    const sub = AppState.addEventListener("change", syncToAppState);

    return () => {
      sub.remove();
      stopStreaming();
    };
  }, [startStreaming, stopStreaming]);
}
