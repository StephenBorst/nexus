// Paper fills as toasts (borst 2026-12-06, the Lab synthesis pass): a new paper open or close on any registered read shows
// a small toast that leaves by itself (6 s), instead of a band that stays on screen. Read from the Wire's `paperRecent`
// (the Lab feed's one request for the Wire; no new fetch); the first read is the baseline, so nothing bursts on arrival.
// Each toast is one trade's line (its own R on a close), and a tap opens that coin in the Inspector with the read pinned.
// The full list lives in the drawer's Recent fills. Rules: app/lib/paperToasts.mjs (tested).
// borst 2026-12-24: two at most, the strategy's shared short name (strategyNames.mjs, same as the coin drawer) instead of
// its rule in full or its id in words, and each one leaves on a sideways
// swipe (it follows the finger; the page still scrolls up and down under it) or on its ×.
import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { L as C, MONO, SURFACE, UI } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { WIRE_URL, WIRE_COPY, wireOk } from "@/lib/feedSources.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { paperEventLine } from "@/lib/wirePipeline.mjs";
import { shortName } from "@/lib/strategyNames.mjs";
import { newToasts, swipeAway, toastKey, SWIPE_SLOP, TOAST_MS, TOAST_MAX } from "@/lib/paperToasts.mjs";
import { SideWords } from "@/components/SideWords";

type Ev = { axis: string; name: string; kind: "open" | "close"; coin: string; side: string; exit?: string; r?: number | null; t: string };

const LEAVE_MS = 180;

function Toast({ e, onGone }: { e: Ev; onGone: (key: string) => void }) {
  const key = toastKey(e);
  const box = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ id: number; x: number; at: number; dx: number } | null>(null);
  const moved = useRef(false); // this press moved the toast, so its click is not a tap
  const [held, setHeld] = useState(false); // under a finger or a pointer: its clock waits
  const [leaving, setLeaving] = useState(false);

  // The drag writes to the element itself: a render per pointer move would make the swipe stutter.
  const put = (x: number, smooth: boolean) => {
    const el = box.current;
    if (!el) return;
    el.style.transition = smooth ? `transform ${LEAVE_MS}ms ease-out, opacity ${LEAVE_MS}ms ease-out` : "none";
    el.style.transform = x ? `translateX(${x}px)` : "";
    el.style.opacity = String(Math.max(0, 1 - Math.abs(x) / (el.offsetWidth || 320)));
  };
  const leave = useCallback((dir: number) => {
    const w = box.current?.offsetWidth || 320;
    setLeaving(true);
    put(dir * (w + 24), true);
  }, []);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => onGone(key), LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving, key, onGone]);
  useEffect(() => {
    if (held || leaving) return;
    const t = setTimeout(() => leave(-1), TOAST_MS);
    return () => clearTimeout(t);
  }, [held, leaving, leave]);

  const end = (ev: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== ev.pointerId) return;
    drag.current = null;
    setHeld(false);
    const dir = cancelled ? 0 : swipeAway({ dx: d.dx, ms: ev.timeStamp - d.at, width: box.current?.offsetWidth });
    if (dir) leave(dir); else put(0, true);
    setTimeout(() => { moved.current = false; }, 0); // the click this release fires comes first; a later key press is a tap
  };

  return (
    <div className="nx-fade-in">
      <div ref={box}
        onPointerDown={(ev) => { if (leaving || ev.button !== 0) return; moved.current = false; drag.current = { id: ev.pointerId, x: ev.clientX, at: ev.timeStamp, dx: 0 }; setHeld(true); }}
        onPointerMove={(ev) => {
          const d = drag.current;
          if (!d || d.id !== ev.pointerId) return;
          d.dx = ev.clientX - d.x;
          if (!moved.current && Math.abs(d.dx) > SWIPE_SLOP) { moved.current = true; try { box.current?.setPointerCapture(ev.pointerId); } catch { /* already released */ } }
          if (moved.current) put(d.dx, false);
        }}
        onPointerUp={(ev) => end(ev, false)} onPointerCancel={(ev) => end(ev, true)}
        onPointerEnter={(ev) => { if (ev.pointerType === "mouse") setHeld(true); }}
        onPointerLeave={(ev) => { if (ev.pointerType === "mouse" && !drag.current) setHeld(false); }}
        style={{ display: "flex", alignItems: "stretch", touchAction: "pan-y", userSelect: "none", borderRadius: 12, background: SURFACE.raised, border: `1px solid ${C.borderStrong}`, boxShadow: "0 8px 24px rgba(0,0,0,0.45)" }}>
        <button type="button" onClick={() => { if (moved.current) return; openMarket(e.coin, e.axis); onGone(key); }}
          style={{ flex: 1, minWidth: 0, textAlign: "left", cursor: "pointer", padding: "9px 0 9px 12px", background: "none", border: "none" }}>
          <span style={{ display: "block", fontFamily: MONO, fontSize: 11, color: C.text.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Paper · <SideWords text={shortName(e.axis, e.name)} /></span>
          <span style={{ display: "block", fontFamily: UI, fontSize: 13.5, color: C.text.bright, marginTop: 2 }}><SideWords text={paperEventLine(e)} /></span>
        </button>
        <button type="button" aria-label="Dismiss" onClick={() => { if (!moved.current) leave(-1); }}
          style={{ flexShrink: 0, width: 44, minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", background: "none", border: "none", color: C.text.muted }}>
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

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
  const gone = useCallback((key: string) => setToasts((cur) => cur.filter((x) => toastKey(x) !== key)), []);
  if (!toasts.length) return null;
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: 16, bottom: "calc(16px + var(--nx-nav-offset, 0px))", zIndex: 9990, display: "flex", flexDirection: "column", gap: 8, maxWidth: "calc(100vw - 32px)", width: 300 }}>
      {toasts.map((e) => <Toast key={toastKey(e)} e={e} onGone={gone} />)}
    </div>
  );
}

export default PaperToasts;
