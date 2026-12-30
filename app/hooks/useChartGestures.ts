// Fingers and mouse on Simple's chart (borst 2026-12-30). One finger up or down = the page scrolls (the browser's own, touch-action:
// pan-y); sideways = back in time; held still for a moment = read candles until it lifts; two fingers = zoom; two taps = reset.
// Mouse: hover reads, drag pans, double click resets. The wheel scrolls the page unless Ctrl / ⌘ is held (a trackpad pinch counts
// as that) or the chart is full screen. Native listeners, because React's touch ones can't stop the page from scrolling.
import { useEffect, useRef, type RefObject } from "react";

export type ChartMoves = {
  pan: (dx: number) => void;
  zoom: (factor: number, clientX: number) => void;
  /** null = let go. */
  read: (clientX: number | null) => void;
  reset: () => void;
};

const HOLD_MS = 150, SLOP = 7, TAP_MS = 250, DOUBLE_MS = 320, DOUBLE_PX = 30;

export function useChartGestures(box: RefObject<HTMLElement>, moves: ChartMoves, full: boolean) {
  const now = useRef(moves);
  useEffect(() => { now.current = moves; });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let mode: "none" | "wait" | "pan" | "read" | "pinch" | "page" = "none";
    let x0 = 0, y0 = 0, x = 0, gap = 0, at = 0, timer = 0, tap = { at: 0, x: 0, y: 0 };
    const onButton = (e: Event) => e.target instanceof Element && !!e.target.closest("button");
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const letGo = () => { window.clearTimeout(timer); mode = "none"; now.current.read(null); };

    const start = (e: TouchEvent) => {
      if (onButton(e)) return;
      window.clearTimeout(timer);
      if (e.touches.length > 1) { mode = "pinch"; gap = spread(e.touches); tap.at = 0; now.current.read(null); return; }
      const t = e.touches[0];
      mode = "wait"; x0 = x = t.clientX; y0 = t.clientY; at = e.timeStamp;
      timer = window.setTimeout(() => { if (mode === "wait") { mode = "read"; now.current.read(x); } }, HOLD_MS);
    };
    const move = (e: TouchEvent) => {
      if (mode === "none" || mode === "page") return;
      const t = e.touches[0];
      if (mode === "pinch") {
        if (e.cancelable) e.preventDefault();
        if (e.touches.length < 2) return;
        const next = spread(e.touches);
        if (gap > 0 && next > 0) now.current.zoom(next / gap, (t.clientX + e.touches[1].clientX) / 2);
        gap = next;
        return;
      }
      if (mode === "wait") {
        const dx = Math.abs(t.clientX - x0), dy = Math.abs(t.clientY - y0);
        if (dx < SLOP && dy < SLOP) return;
        window.clearTimeout(timer);
        mode = dx > dy ? "pan" : "page";
        if (mode === "page") return;
      }
      if (e.cancelable) e.preventDefault();
      if (mode === "read") now.current.read(t.clientX);
      else now.current.pan(t.clientX - x);
      x = t.clientX;
    };
    const end = (e: TouchEvent) => {
      if (mode === "none") return;
      if (e.touches.length) { now.current.read(null); mode = "page"; return; } // one of two fingers lifted: nothing more until both have
      const tapped = mode === "wait" && e.timeStamp - at < TAP_MS;
      letGo();
      if (!tapped) { tap.at = 0; return; }
      if (tap.at && e.timeStamp - tap.at < DOUBLE_MS && Math.hypot(x0 - tap.x, y0 - tap.y) < DOUBLE_PX) { tap.at = 0; now.current.reset(); }
      else tap = { at: e.timeStamp, x: x0, y: y0 };
    };

    let held = false;
    const down = (e: PointerEvent) => { if (e.pointerType === "mouse" && e.button === 0 && !onButton(e)) { held = true; x = e.clientX; el.setPointerCapture(e.pointerId); now.current.read(null); } };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (held) { now.current.pan(e.clientX - x); x = e.clientX; } else now.current.read(onButton(e) ? null : e.clientX);
    };
    const up = (e: PointerEvent) => { if (e.pointerType === "mouse") held = false; };
    const out = (e: PointerEvent) => { if (e.pointerType === "mouse" && !held) now.current.read(null); };
    const twice = (e: MouseEvent) => { if (!onButton(e)) now.current.reset(); };
    const wheel = (e: WheelEvent) => {
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!sideways && !full && !e.ctrlKey && !e.metaKey) return; // the page's
      e.preventDefault();
      const px = e.deltaMode === 1 ? 16 : 1;
      if (sideways) now.current.pan(-e.deltaX * px);
      else now.current.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * px)) * (e.ctrlKey ? 0.01 : 0.004)), e.clientX);
    };
    const gone = () => { held = false; letGo(); };

    const hard = { passive: false } as const;
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, hard);
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", gone);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", over);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", out);
    el.addEventListener("dblclick", twice);
    el.addEventListener("wheel", wheel, hard);
    window.addEventListener("blur", gone);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", gone);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", over);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", out);
      el.removeEventListener("dblclick", twice);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("blur", gone);
    };
  }, [box, full]);
}
