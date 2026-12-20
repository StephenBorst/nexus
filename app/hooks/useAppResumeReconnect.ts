import { useEffect, useRef, useState } from "react";
import { mutate } from "swr";
import { useWS } from "@orderly.network/hooks";
import { wakeLabFeed } from "@/hooks/useLabFeed";
import { WATCH_EVERY_MS, feedVerdict, feedTicks, pausedView, setPausedView, setFeedRetry } from "@/lib/priceFeedWatch.mjs";

/**
 * useAppResumeReconnect: keeps Orderly's sockets alive on phones / the Android TWA, quietly.
 *
 * MUST only be called from a component rendered inside OrderlyProvider AFTER its configStore is ready (see
 * <AppResumeReconnect /> in App.tsx, which gates the mount). useWS() is called unconditionally: hook order is fixed.
 *
 * 1. Ticks come from the WebSockets themselves (ws.client.public / ws.client.private "message"), re-bound whenever the
 *    SDK swaps a socket. Orderly's WS class emits only "status:change": the old ws.on("message") never fired (2026-12-19).
 *    Tick times live in priceFeedWatch.mjs `feedTicks` (the Bracket Ticket reads the private one).
 * 2. A watchdog every WATCH_EVERY_MS while the page is visible runs feedVerdict on EACH socket: one silent past the
 *    server's 10 s ping is closed (the SDK reopens + re-subscribes), a closed one reopened, with backoff. The private
 *    socket only exists once the account is signed in; no private socket = nothing to watch.
 * 3. Prices quiet PILL_AFTER_MS in view = the pill for PRICE_PILL_MAX_MS, then a quiet amber dot in the header
 *    (PriceFeedDot.tsx) until a price message arrives (pausedView). retry() reconnects now; dismiss() goes straight to the
 *    dot. It is the PRICE socket, never the wallet (app/lib/pricePill.mjs).
 * 4. Every resume (visibilitychange / resume / online, debounced DEBOUNCE_MS) wakes the Lab feed, and after a long
 *    absence (STALE_THRESHOLD_MS) revalidates Orderly's positions / holding / orders.
 */

const STALE_THRESHOLD_MS = 15_000;
const DEBOUNCE_MS = 500;

export function recordWsTick(): void {
  feedTicks.tickPublic();
}

export function getLastWsTickTime(): number {
  return feedTicks.publicAt();
}

/** The SDK's WS as it is at runtime (@orderly.network/net 3.5.0; names pinned by priceFeedWatch.test.mjs). */
interface OrderlyWsRuntime {
  client?: { public?: WebSocket; private?: WebSocket };
  reconnectPublic?: () => void;
  reconnectPrivate?: () => void;
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
  off?: (event: string, cb: (...args: unknown[]) => void) => void;
}

type Side = "public" | "private";
interface Nudges { count: number; at: number }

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
  const [view, setView] = useState<"pill" | "dot" | null>(null);
  const pausedSince = useRef<number | null>(null);
  const dismissed = useRef(false);
  const nudges = useRef<Record<Side, Nudges>>({ public: { count: 0, at: 0 }, private: { count: 0, at: 0 } });
  const visibleSince = useRef(Date.now());
  const hiddenAt = useRef<number | null>(null);
  const debounceTimer = useRef<number | null>(null);

  const show = (v: "pill" | "dot" | null) => { setView(v); setPausedView(v); };

  const nudge = (side: Side, kind: "close" | "reopen") => {
    const n = nudges.current[side];
    n.at = Date.now();
    n.count = Math.min(n.count + 1, 10);
    try {
      const sock = ws?.client?.[side];
      if (kind === "close" && sock && sock.readyState <= 1) sock.close(3888); // the SDK's own "silent" code: it reopens
      else if (side === "public") ws?.reconnectPublic?.();
      else ws?.reconnectPrivate?.();
    } catch {
      // the next look tries again
    }
  };

  // 1 + 2 + 3: ticks from the sockets themselves, and the watchdog
  useEffect(() => {
    if (!ws) return;
    const bound: Record<Side, WebSocket | null> = { public: null, private: null };
    const onPublic = () => {
      feedTicks.tickPublic();
      nudges.current.public.count = 0;
      pausedSince.current = null;
      dismissed.current = false;
      show(null);
    };
    const onPrivate = () => {
      feedTicks.tickPrivate();
      nudges.current.private.count = 0;
    };
    const handler: Record<Side, () => void> = { public: onPublic, private: onPrivate };
    const bind = () => {
      for (const side of ["public", "private"] as Side[]) {
        const sock = ws.client?.[side] ?? null;
        if (sock === bound[side]) continue;
        bound[side]?.removeEventListener("message", handler[side]);
        bound[side] = sock;
        bound[side]?.addEventListener("message", handler[side]);
      }
    };
    const verdict = (side: Side, lastAt: number, sock: WebSocket | null) =>
      feedVerdict({
        now: Date.now(),
        lastMessageAt: lastAt,
        visibleSince: visibleSince.current,
        readyState: sock ? sock.readyState : null,
        visible: !document.hidden,
        online: navigator.onLine !== false,
        lastNudgeAt: nudges.current[side].at,
        nudges: nudges.current[side].count,
      });
    const look = () => {
      bind();
      const now = Date.now();
      const pub = verdict("public", feedTicks.publicAt(), ws.client?.public ?? null);
      if (pub.nudge) nudge("public", pub.nudge);
      const priv = ws.client?.private ?? null;
      if (priv) {
        const v = verdict("private", feedTicks.privateAt(), priv);
        if (v.nudge) nudge("private", v.nudge);
      }
      if (pub.pill && pausedSince.current === null) pausedSince.current = now;
      if (!pub.pill && document.hidden) return; // a hidden page keeps what it showed; the next look in view decides
      show(pausedView({ paused: pub.pill, pausedSince: pausedSince.current, now, dismissed: dismissed.current }) as "pill" | "dot" | null);
    };
    const onStatus = () => bind(); // the SDK opened a new socket: listen on it at once
    bind();
    ws.on?.("status:change", onStatus);
    const timer = window.setInterval(look, WATCH_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      ws.off?.("status:change", onStatus);
      bound.public?.removeEventListener("message", onPublic);
      bound.private?.removeEventListener("message", onPrivate);
      setPausedView(null);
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
        nudges.current.public.count = 0;
        nudges.current.private.count = 0;
        pausedSince.current = null; // a fresh stretch: the pill gets its 10 s again if prices stay paused
        dismissed.current = false;
        show(null);
        wakeLabFeed(); // the Lab's boards come back with the socket
        if (away > STALE_THRESHOLD_MS || now - feedTicks.publicAt() > STALE_THRESHOLD_MS) revalidateAccount();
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

  // A tap on the pill or the dot: reconnect the price socket now (no backoff wait) and refresh the Lab's boards.
  const retry = () => {
    nudges.current.public.count = 0;
    visibleSince.current = Date.now();
    pausedSince.current = null;
    dismissed.current = false;
    show(null);
    const sock = ws?.client?.public;
    nudge("public", sock && sock.readyState <= 1 ? "close" : "reopen");
    wakeLabFeed();
  };
  const retryRef = useRef(retry);
  retryRef.current = retry;
  useEffect(() => { setFeedRetry(() => retryRef.current()); return () => setFeedRetry(null); }, []);
  const dismiss = () => { dismissed.current = true; if (view === "pill") show("dot"); };

  return { isReconnecting: view === "pill", view, retry, dismiss };
}
