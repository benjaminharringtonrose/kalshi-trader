import { useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { updateTicker, setConnected, setTickerRsi } from "../store/cryptoPricesSlice";
import { LIVE_COINBASE_PRODUCT_IDS } from "../lib/liveCryptoAssets";
import {
  type CandleClose,
  computeRsiFromCloses,
  fetchCoinbase1mCandles,
  seedCandleBuffer,
  upsertCandleBuffer,
} from "../lib/coinbaseRsi";

const WS_URL = "wss://ws-feed.exchange.coinbase.com";

const MAX_RECONNECT_MS = 30_000;

export function useCoinbaseTicker() {
  const dispatch = useDispatch();
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectDelay = useRef(1_000);
  const unmounted = useRef(false);
  const candleBuffers = useRef<Record<string, CandleClose[]>>({});

  useEffect(() => {
    unmounted.current = false;

    function publishRsi(productId: string) {
      const buffer = candleBuffers.current[productId];
      if (!buffer || buffer.length < 2) return;
      const rsi = computeRsiFromCloses(buffer);
      if (!Number.isFinite(rsi)) return;
      dispatch(setTickerRsi({ productId, rsi }));
    }

    async function bootstrapCandlesFromRest() {
      await Promise.all(
        LIVE_COINBASE_PRODUCT_IDS.map(async (productId) => {
          try {
            const candles = await fetchCoinbase1mCandles(productId, 20);
            if (unmounted.current || candles.length < 2) return;
            candleBuffers.current[productId] = seedCandleBuffer(candles);
            publishRsi(productId);
          } catch {
            // REST may fail on web (CORS); WS candles backfill over time.
          }
        }),
      );
    }

    function connect() {
      if (unmounted.current) return;

      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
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
        try {
          const msg = JSON.parse(
            typeof event.data === "string" ? event.data : "",
          );

          if (msg.type === "candle" && msg.product_id) {
            const close = parseFloat(msg.close);
            const time = parseInt(String(msg.time), 10);
            if (!Number.isFinite(close) || close <= 0 || !Number.isFinite(time)) {
              return;
            }
            const productId = msg.product_id as string;
            const prev = candleBuffers.current[productId] ?? [];
            candleBuffers.current[productId] = upsertCandleBuffer(prev, {
              start: time,
              close,
            });
            publishRsi(productId);
            return;
          }

          if (msg.type !== "ticker" || !msg.product_id) return;

          const price = parseFloat(msg.price);
          const open24h = parseFloat(msg.open_24h);
          if (!Number.isFinite(price) || price <= 0) return;

          dispatch(
            updateTicker({
              productId: msg.product_id as string,
              data: {
                price,
                open24h,
                high24h: parseFloat(msg.high_24h) || 0,
                low24h: parseFloat(msg.low_24h) || 0,
                volume24h: parseFloat(msg.volume_24h) || 0,
                changePct:
                  open24h > 0 ? ((price - open24h) / open24h) * 100 : 0,
                lastUpdated: Date.now(),
              },
            }),
          );
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        dispatch(setConnected(false));
        if (unmounted.current) return;
        const delay = reconnectDelay.current;
        reconnectDelay.current = Math.min(delay * 2, MAX_RECONNECT_MS);
        setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      unmounted.current = true;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [dispatch]);
}
