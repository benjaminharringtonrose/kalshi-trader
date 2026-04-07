import { useEffect, useRef } from "react";
import { useDispatch } from "react-redux";
import { updateTicker, setConnected } from "../store/cryptoPricesSlice";

const WS_URL = "wss://ws-feed.exchange.coinbase.com";

const PRODUCT_IDS = [
  "BTC-USD",
  "ETH-USD",
  "SOL-USD",
  "XRP-USD",
  "DOGE-USD",
  "BNB-USD",
  "HYPE-USD",
];

const MAX_RECONNECT_MS = 30_000;

export function useCoinbaseTicker() {
  const dispatch = useDispatch();
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectDelay = useRef(1_000);
  const unmounted = useRef(false);

  useEffect(() => {
    unmounted.current = false;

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
            product_ids: PRODUCT_IDS,
            channels: ["ticker"],
          }),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(
            typeof event.data === "string" ? event.data : "",
          );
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
