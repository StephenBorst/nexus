import { useEffect, useRef, useState } from "react";
import { mutate } from "swr";
import { useWS } from "@orderly.network/hooks";
import { wakeLabFeed } from "@/hooks/useLabFeed";
import { PRICE_PILL_MAX_MS } from "@/lib/pricePill.mjs";

/**
 * useAppResumeReconnect
 *
 * Lifecycle recovery hook for Android TWA / mobile environments.
 *
 * MUST only be called from a component that is rendered inside OrderlyProvider AFTER its
 * configStore is ready (see <AppResumeReconnect /> in App.tsx, which gates the mount). The
 * hook calls useWS() unconditionally so the hook order is identical on every render. Do not
 * wrap useWS() in a condition or try/catch here: that is a Rules of Hooks violation.
 *
 * 1. Listens to document visibilitychange (when !document.hidden), document resume (Page Lifecycle API),
 *    and window online.
 * 2. Debounces rapid duplicate events (500ms) to avoid reconnect storms on app switches.
 * 3. Tracks last WS tick / message timestamp. If closed, disconnected, or stale (>15s),
 *    triggers exponential backoff reconnect + SWR revalidation of Orderly account/positions.
 * 4. Surfaces isReconnecting if recovery takes >3s, clearing when live ticks resume, and on its own after
 *    PRICE_PILL_MAX_MS (borst 2026-12-11: it used to stay forever when no tick came back). retry() reconnects now;
 *    dismiss() hides it. It is the PRICE socket, never the wallet (app/lib/pricePill.mjs).
 * 5. Wakes the Lab feed (useLabFeed.ts) on every resume, so the Lab's public boards refresh with the socket.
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

export function useAppResumeReconnect() {
  const ws = useWS();
  const [isReconnecting, setIsReconnecting] = useState(false);
  const reconnectAttempts = useRef(0);
  const debounceTimer = useRef<number | null>(null);
  const pillTimer = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);

  const clearTimers = () => {
    if (pillTimer.current) { window.clearTimeout(pillTimer.current); pillTimer.current = null; }
    if (hideTimer.current) { window.clearTimeout(hideTimer.current); hideTimer.current = null; }
  };
  const showPill = () => {
    setIsReconnecting(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => { setIsReconnecting(false); hideTimer.current = null; }, PRICE_PILL_MAX_MS);
  };
  const dismiss = () => { clearTimers(); setIsReconnecting(false); };

  useEffect(() => {
    // Record ticks whenever WS emits messages
    const wsClient = ws as unknown as WsLike;
    if (wsClient && typeof wsClient.on === "function") {
      const handleMessage = () => {
        recordWsTick();
        if (isReconnecting) {
          reconnectAttempts.current = 0;
          dismiss();
        }
      };
      wsClient.on("message", handleMessage);
      return () => {
        if (typeof wsClient.off === "function") {
          wsClient.off("message", handleMessage);
        }
      };
    }
  }, [ws, isReconnecting]);

  useEffect(() => {
    const triggerRecovery = () => {
      // the Lab's boards come back with the socket (labFeed.mjs: refreshes only what wasn't just read)
      wakeLabFeed();
      const now = Date.now();
      const isStale = now - lastWsMessageTime > STALE_THRESHOLD_MS;

      // Check if WS is disconnected, closed, or stale
      let needsReconnect = isStale;
      const wsClient = ws as unknown as WsLike;
      if (wsClient && typeof wsClient.getState === "function") {
        const state = wsClient.getState();
        // 0: CONNECTING, 1: OPEN, 2: CLOSING, 3: CLOSED
        if (state !== 1) {
          needsReconnect = true;
        }
      }

      if (needsReconnect) {
        if (!pillTimer.current) {
          pillTimer.current = window.setTimeout(() => {
            pillTimer.current = null;
            showPill();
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
        if (wsClient && typeof wsClient.reconnect === "function") {
          const attempt = reconnectAttempts.current;
          const baseDelay = Math.min(500 * Math.pow(2, attempt), 15_000);
          const jitter = Math.random() * 250;
          const delay = baseDelay + jitter;

          window.setTimeout(() => {
            try {
              wsClient.reconnect?.();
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

    // 1. visibilitychange
    document.addEventListener("visibilitychange", handleLifecycleEvent);
    // 2. Chrome Android Page Lifecycle "resume" event
    document.addEventListener("resume" as keyof DocumentEventMap, handleLifecycleEvent as EventListener);
    // 3. window online
    window.addEventListener("online", handleLifecycleEvent);

    return () => {
      document.removeEventListener("visibilitychange", handleLifecycleEvent);
      document.removeEventListener("resume" as keyof DocumentEventMap, handleLifecycleEvent as EventListener);
      window.removeEventListener("online", handleLifecycleEvent);
      if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
      if (pillTimer.current) window.clearTimeout(pillTimer.current);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [ws]);

  // A tap on the pill: reconnect the price socket now (no backoff wait) and refresh the Lab's boards.
  const retry = () => {
    dismiss();
    reconnectAttempts.current = 0;
    try { (ws as unknown as WsLike)?.reconnect?.(); } catch { /* the next resume tries again */ }
    wakeLabFeed();
  };

  return { isReconnecting, retry, dismiss };
}
