import { useEffect, useRef, useState } from "react";
import { mutate } from "swr";
import { useWS } from "@orderly.network/hooks";
import { wakeLabFeed } from "@/hooks/useLabFeed";
import { PRICE_PILL_MAX_MS } from "@/lib/pricePill.mjs";
import { WATCH_EVERY_MS, feedVerdict } from "@/lib/priceFeedWatch.mjs";

/**
 * useAppResumeReconnect: keeps Orderly's live PRICE socket alive on phones / the Android TWA, quietly.
 *
 * MUST only be called from a component rendered inside OrderlyProvider AFTER its configStore is ready (see
 * <AppResumeReconnect /> in App.tsx, which gates the mount). useWS() is called unconditionally: hook order is fixed.
 *
 * 1. Ticks come from the public WebSocket itself (ws.client.public "message"), re-bound whenever the SDK swaps the
 *    socket. Orderly's WS class emits only "status:change": the old ws.on("message") never fired (2026-12-19).
 * 2. A watchdog every WATCH_EVERY_MS while the page is visible runs feedVerdict (app/lib/priceFeedWatch.mjs): a socket
 *    silent past the server's 10 s ping is closed (the SDK reopens + re-subscribes), a closed one reopened, with backoff.
 * 3. The pill shows only when prices have really been quiet PILL_AFTER_MS since the page came back into view, hides on
 *    the first message, and on its own after PRICE_PILL_MAX_MS (then stays hidden until a message or the next resume).
 *    It is the PRICE socket, never the wallet (app/lib/pricePill.mjs). retry() reconnects now.
 * 4. Every resume (visibilitychange / resume / online, debounced DEBOUNCE_MS) wakes the Lab feed, and after a long
 *    absence (STALE_THRESHOLD_MS) revalidates Orderly's positions / holding / orders.
 */

const STALE_THRESHOLD_MS = 15_000;
const DEBOUNCE_MS = 500;

let lastWsMessageTime = Date.now();

export function recordWsTick(): void {
  lastWsMessageTime = Date.now();
}

export function getLastWsTickTime(): number {
  return lastWsMessageTime;
}

/** The SDK's WS as it is at runtime (@orderly.network/net 3.5.0; names pinned by priceFeedWatch.test.mjs). */
interface OrderlyWsRuntime {
  client?: { public?: WebSocket };
  reconnectPublic?: () => void;
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
  off?: (event: string, cb: (...args: unknown[]) => void) => void;
}

function revalidateAccount() {
  try {
    mutate(
      (key: unknown) =>
        typeof key === "string" &&
        (key.includes("/v1/positions") || key.includes("/v1/client/holding") || key.includes("/v1/orders")),
      undefined,
      { revalidate: true },
    );
  } catch {
    // graceful fallback
  }
}

export function useAppResumeReconnect() {
  const wsHook = useWS();
  const ws = wsHook as unknown as OrderlyWsRuntime;
  const [isReconnecting, setIsReconnecting] = useState(false);
  const shown = useRef(false);
  const suppressed = useRef(false); // auto-hidden: stays hidden until a message or the next resume
  const hideTimer = useRef<number | null>(null);
  const nudges = useRef(0);
  const lastNudgeAt = useRef(0);
  const visibleSince = useRef(Date.now());
  const hiddenAt = useRef<number | null>(null);
  const debounceTimer = useRef<number | null>(null);

  const hidePill = () => {
    if (hideTimer.current) { window.clearTimeout(hideTimer.current); hideTimer.current = null; }
    shown.current = false;
    setIsReconnecting(false);
  };
  const showPill = () => {
    if (shown.current || suppressed.current) return;
    shown.current = true;
    setIsReconnecting(true);
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null;
      suppressed.current = true;
      hidePill();
    }, PRICE_PILL_MAX_MS);
  };
  const dismiss = () => { suppressed.current = true; hidePill(); };

  const nudge = (kind: "close" | "reopen") => {
    lastNudgeAt.current = Date.now();
    nudges.current = Math.min(nudges.current + 1, 10);
    try {
      const sock = ws?.client?.public;
      if (kind === "close" && sock && sock.readyState <= 1) sock.close(3888); // the SDK's own "silent" code: it reopens
      else ws?.reconnectPublic?.();
    } catch {
      // the next look tries again
    }
  };

  // 1 + 2: ticks from the socket itself, and the watchdog
  useEffect(() => {
    if (!ws) return;
    let bound: WebSocket | null = null;
    const onMessage = () => {
      recordWsTick();
      nudges.current = 0;
      suppressed.current = false;
      if (shown.current) hidePill();
    };
    const bind = () => {
      const sock = ws.client?.public ?? null;
      if (sock === bound) return;
      bound?.removeEventListener("message", onMessage);
      bound = sock;
      bound?.addEventListener("message", onMessage);
    };
    const look = () => {
      bind();
      const v = feedVerdict({
        now: Date.now(),
        lastMessageAt: lastWsMessageTime,
        visibleSince: visibleSince.current,
        readyState: ws.client?.public ? ws.client.public.readyState : null,
        visible: !document.hidden,
        online: navigator.onLine !== false,
        lastNudgeAt: lastNudgeAt.current,
        nudges: nudges.current,
      });
      if (v.nudge) nudge(v.nudge);
      if (v.pill) showPill();
      else if (shown.current) hidePill();
    };
    const onStatus = () => bind(); // the SDK opened a new socket: listen on it at once
    bind();
    ws.on?.("status:change", onStatus);
    const timer = window.setInterval(look, WATCH_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      ws.off?.("status:change", onStatus);
      bound?.removeEventListener("message", onMessage);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [ws]);

  // 4: resume
  useEffect(() => {
    const onLifecycle = () => {
      if (document.hidden) {
        if (hiddenAt.current === null) hiddenAt.current = Date.now();
        return;
      }
      if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
      debounceTimer.current = window.setTimeout(() => {
        debounceTimer.current = null;
        const now = Date.now();
        const away = hiddenAt.current === null ? 0 : now - hiddenAt.current;
        hiddenAt.current = null;
        visibleSince.current = now; // hidden time never counts as "quiet"
        nudges.current = 0;
        suppressed.current = false;
        wakeLabFeed(); // the Lab's boards come back with the socket
        if (away > STALE_THRESHOLD_MS || now - lastWsMessageTime > STALE_THRESHOLD_MS) revalidateAccount();
      }, DEBOUNCE_MS);
    };
    document.addEventListener("visibilitychange", onLifecycle);
    document.addEventListener("resume" as keyof DocumentEventMap, onLifecycle as EventListener);
    window.addEventListener("online", onLifecycle);
    return () => {
      document.removeEventListener("visibilitychange", onLifecycle);
      document.removeEventListener("resume" as keyof DocumentEventMap, onLifecycle as EventListener);
      window.removeEventListener("online", onLifecycle);
      if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
    };
  }, []);

  // A tap on the pill: reconnect the price socket now (no backoff wait) and refresh the Lab's boards.
  const retry = () => {
    hidePill();
    suppressed.current = false;
    nudges.current = 0;
    visibleSince.current = Date.now();
    const sock = ws?.client?.public;
    nudge(sock && sock.readyState <= 1 ? "close" : "reopen");
    wakeLabFeed();
  };

  return { isReconnecting, retry, dismiss };
}
