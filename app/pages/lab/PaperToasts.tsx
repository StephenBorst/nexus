// Paper fills as toasts (borst 2026-12-06, the Lab synthesis pass): a new paper open or close on any registered read shows
// a small toast that leaves by itself (6 s), instead of a band that stays on screen. Read from the Wire's `paperRecent`
// (the Lab feed's one request for the Wire; no new fetch); the first read is the baseline, so nothing bursts on arrival.
// Each toast is one trade's line (its own R on a close), and a tap opens that coin in the Inspector with the read pinned.
// The full list lives in the drawer's Recent fills. Rules: app/lib/paperToasts.mjs (tested).
import { useEffect, useRef, useState } from "react";
import { C, MONO, UI } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { WIRE_URL, WIRE_COPY, wireOk } from "@/lib/feedSources.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { paperEventLine } from "@/lib/wirePipeline.mjs";
import { newToasts, toastKey, TOAST_MS, TOAST_MAX } from "@/lib/paperToasts.mjs";

type Ev = { axis: string; name: string; kind: "open" | "close"; coin: string; side: string; exit?: string; r?: number | null; t: string };

export function PaperToasts() {
  const seen = useRef<Set<string> | null>(null);
  const [toasts, setToasts] = useState<Ev[]>([]);
  // the Wire's own shared read; a saved copy is never a new event (only a live read moves the baseline forward)
  const feed = useFeed<{ paperRecent?: Ev[] }>(WIRE_URL, { everyMs: 60_000, copyKey: WIRE_COPY, valid: wireOk });
  const recent = feed.entry?.source === "live" ? feed.entry.data?.paperRecent : undefined;
  useEffect(() => {
    if (!Array.isArray(recent)) return;
    const { fresh, next } = newToasts(recent, seen.current);
    seen.current = next;
    if (fresh.length) setToasts((cur) => [...fresh, ...cur].slice(0, TOAST_MAX));
  }, [recent]);
  useEffect(() => {
    if (!toasts.length) return;
    const t = setTimeout(() => setToasts((cur) => cur.slice(0, -1)), TOAST_MS);
    return () => clearTimeout(t);
  }, [toasts]);
  if (!toasts.length) return null;
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: 16, bottom: "calc(16px + var(--nx-nav-offset, 0px))", zIndex: 9990, display: "flex", flexDirection: "column", gap: 8, maxWidth: "calc(100vw - 32px)", width: 340 }}>
      {toasts.map((e) => (
        <button key={toastKey(e)} type="button" className="nx-fade-in" onClick={() => { openMarket(e.coin, e.axis); setToasts((cur) => cur.filter((x) => toastKey(x) !== toastKey(e))); }}
          style={{ textAlign: "left", cursor: "pointer", padding: "10px 12px", borderRadius: 8, background: C.surface, border: `1px solid ${C.borderStrong}`, boxShadow: "0 8px 24px rgba(0,0,0,0.45)" }}>
          <span style={{ display: "block", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>PAPER · {e.name}</span>
          <span style={{ display: "block", fontFamily: UI, fontSize: 13.5, color: C.text.bright, marginTop: 3 }}>{paperEventLine(e)}</span>
        </button>
      ))}
    </div>
  );
}

export default PaperToasts;
