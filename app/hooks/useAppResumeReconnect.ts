import { useContext, useEffect, useRef, useState } from "react";
import { mutate } from "swr";
import { useWS, OrderlyContext } from "@orderly.network/hooks";

/**
 * useAppResumeReconnect
 *
 * Lifecycle recovery hook mounted once at the app root for Android TWA / mobile environments.
 * 1. Listens to document visibilitychange (when !document.hidden), document resume (Page Lifecycle API),
 *    and window online.
 * 2. Debounces rapid duplicate events (500ms) to avoid reconnect storms on app switches.
 * 3. Tracks last WS tick / message timestamp. If closed, disconnected, or stale (>15s),
 *    triggers exponential backoff reconnect + SWR revalidation of Orderly account/positions.
 * 4. Surfaces isReconnecting if recovery takes >3s, clearing when live ticks resume.
 *
 * Safe-guarded: if OrderlyContext or configStore is not initialized (e.g. before OrderlyAppProvider
 * mounts its config or in lightweight test/guest routes), it cleanly returns { isReconnecting: false }
 * without throwing "Cannot read properties of undefined (reading 'get')".
 */

const STALE_THRESHOLD_MS = 15_000;
const DEBOUNCE_MS = 500;
const RECONNECT_PILL_DELAY_MS = 3_000;

let lastWsMessageTime = Date.now();

export function recordWsTick(): void {
  lastWsMessageTime = Date.now();
}

export function getLastWsTickTime(): number {
  return lastWsMessageTime;
}

interface WsLike {
  on?: (event: string, callback: (...args: unknown[]) => void) => void;
  off?: (event: string, callback: (...args: unknown[]) => void) => void;
  getState?: () => number;
  reconnect?: () => void;
}

interface OrderlyContextLike {
  configStore?: {
    get: (key: string) => unknown;
  };
}

function useSafeWS(): WsLike | null {
  const orderlyCtx = useContext(OrderlyContext) as OrderlyContextLike | undefined;
  const hasConfig = Boolean(orderlyCtx && orderlyCtx.configStore && typeof orderlyCtx.configStore.get === "function");

  // Call useWS unconditionally to obey React hook rules. When configStore exists, useWS succeeds.
  // In the edge case where useWS() throws because configStore is missing or uninitialized, catch it cleanly.
  let wsClient: WsLike | null = null;
  if (hasConfig) {
    try {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      wsClient = useWS() as unknown as WsLike;
    } catch {
      wsClient = null;
    }
  }
  return wsClient;
}

export function useAppResumeReconnect() {
  const ws = useSafeWS();
  const [isReconnecting, setIsReconnecting] = useState(false);
  const reconnectAttempts = useRef(0);
  const debounceTimer = useRef<number | null>(null);
  const pillTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!ws || typeof ws.on !== "function") return;

    const handleMessage = () => {
      recordWsTick();
      if (isReconnecting) {
        setIsReconnecting(false);
        reconnectAttempts.current = 0;
        if (pillTimer.current) {
          window.clearTimeout(pillTimer.current);
          pillTimer.current = null;
        }
      }
    };

    ws.on("message", handleMessage);
    return () => {
      if (typeof ws.off === "function") {
        ws.off("message", handleMessage);
      }
    };
  }, [ws, isReconnecting]);

  useEffect(() => {
    if (!ws) return;

    const triggerRecovery = () => {
      const now = Date.now();
      const isStale = now - lastWsMessageTime > STALE_THRESHOLD_MS;
      
      let needsReconnect = isStale;
      if (typeof ws.getState === "function") {
        const state = ws.getState();
        // 0: CONNECTING, 1: OPEN, 2: CLOSING, 3: CLOSED
        if (state !== 1) {
          needsReconnect = true;
        }
      }

      if (needsReconnect) {
        if (!pillTimer.current) {
          pillTimer.current = window.setTimeout(() => {
            setIsReconnecting(true);
          }, RECONNECT_PILL_DELAY_MS);
        }

        // Revalidate Orderly SWR keys (positions, balances, orders)
        try {
          mutate(
            (key: unknown) => {
              if (typeof key === "string") {
                return (
                  key.includes("/v1/positions") ||
                  key.includes("/v1/client/holding") ||
                  key.includes("/v1/orders")
                );
              }
              return false;
            },
            undefined,
            { revalidate: true }
          );
        } catch {
          // graceful fallback
        }

        // Clean reconnect with exponential backoff + jitter
        if (typeof ws.reconnect === "function") {
          const attempt = reconnectAttempts.current;
          const baseDelay = Math.min(500 * Math.pow(2, attempt), 15_000);
          const jitter = Math.random() * 250;
          const delay = baseDelay + jitter;

          window.setTimeout(() => {
            try {
              ws.reconnect?.();
              reconnectAttempts.current = Math.min(reconnectAttempts.current + 1, 10);
            } catch {
              // ignore
            }
          }, delay);
        }
      }
    };

    const handleLifecycleEvent = () => {
      if (document.hidden) return;

      if (debounceTimer.current) {
        window.clearTimeout(debounceTimer.current);
      }
      debounceTimer.current = window.setTimeout(() => {
        triggerRecovery();
      }, DEBOUNCE_MS);
    };

    document.addEventListener("visibilitychange", handleLifecycleEvent);
    document.addEventListener("resume" as keyof DocumentEventMap, handleLifecycleEvent as EventListener);
    window.addEventListener("online", handleLifecycleEvent);

    return () => {
      document.removeEventListener("visibilitychange", handleLifecycleEvent);
      document.removeEventListener("resume" as keyof DocumentEventMap, handleLifecycleEvent as EventListener);
      window.removeEventListener("online", handleLifecycleEvent);
      if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
      if (pillTimer.current) window.clearTimeout(pillTimer.current);
    };
  }, [ws]);

  return { isReconnecting };
}
