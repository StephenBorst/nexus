// Fingers and mouse on Simple's chart (borst 2026-12-30). One finger up or down = the page scrolls (the browser's own, touch-action:
// pan-y); sideways = back in time; held still for a moment = read candles until it lifts; two fingers = independent X/Y pinch + vertical
// pan; two taps = full reset. Right-hand price axis strip (touch-action: none, ns-resize): drag up/down to scale Y, double-tap/click
// to reset Y scale only. Native listeners, because React's touch ones can't stop the page from scrolling.
import { useEffect, useRef, type RefObject } from "react";

export type PinchFrame = {
  dx: number;
  dy: number;
  midX: number;
  midY: number;
};

export type ChartMoves = {
  pan: (dx: number) => void;
  zoom: (factor: number, clientX: number) => void;
  /** Capture gesture-start snapshot for independent X/Y pinch + vertical pan. */
  pinchStart?: () => void;
  /** Apply two-finger gesture frame measured against the gesture-start snapshot. */
  pinch?: (start: PinchFrame, cur: PinchFrame) => void;
  /** Capture gesture-start snapshot for right-hand price axis drag. */
  axisStart?: () => void;
  /** Drag delta in px on the right-hand price axis (negative = up = stretch candles). */
  axisDrag?: (dy: number) => void;
  /** null = let go. */
  read: (clientX: number | null) => void;
  /** Double-tap/double-click on the price axis strip: reset Y scale only (keep X zoom). */
  resetY?: () => void;
  /** Double-tap/double-click on the chart canvas: reset both X zoom and Y scale. */
  reset: () => void;
};

const HOLD_MS = 150, SLOP = 7, TAP_MS = 250, DOUBLE_MS = 320, DOUBLE_PX = 30;

const pinchFrame = (t: TouchList): PinchFrame => ({
  dx: t[1].clientX - t[0].clientX,
  dy: t[1].clientY - t[0].clientY,
  midX: (t[0].clientX + t[1].clientX) / 2,
  midY: (t[0].clientY + t[1].clientY) / 2,
});

export function useChartGestures(box: RefObject<HTMLElement>, moves: ChartMoves, full: boolean, axisBox?: RefObject<HTMLElement>) {
  const now = useRef(moves);
  useEffect(() => { now.current = moves; });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let mode: "none" | "wait" | "pan" | "read" | "pinch" | "page" = "none";
    let x0 = 0, y0 = 0, x = 0, gap = 0, at = 0, timer = 0, tap = { at: 0, x: 0, y: 0 };
    let p0: PinchFrame | null = null;
    const onButton = (e: Event) => e.target instanceof Element && !!e.target.closest("button");
    const onAxis = (e: Event) => {
      const axis = axisBox?.current;
      return !!axis && e.target instanceof Node && axis.contains(e.target);
    };
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const letGo = () => { window.clearTimeout(timer); mode = "none"; p0 = null; now.current.read(null); };

    const start = (e: TouchEvent) => {
      if (onButton(e)) return;
      if (e.touches.length === 1 && onAxis(e)) return;
      window.clearTimeout(timer);
      if (e.touches.length > 1) {
        mode = "pinch";
        gap = spread(e.touches);
        p0 = pinchFrame(e.touches);
        tap.at = 0;
        now.current.read(null);
        now.current.pinchStart?.();
        return;
      }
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
        const cur = pinchFrame(e.touches);
        if (now.current.pinch && p0) {
          now.current.pinch(p0, cur);
        } else {
          const next = spread(e.touches);
          if (gap > 0 && next > 0) now.current.zoom(next / gap, cur.midX);
          gap = next;
        }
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
      if (e.touches.length) { now.current.read(null); p0 = null; mode = "page"; return; } // one of two fingers lifted: nothing more until both have
      const tapped = mode === "wait" && e.timeStamp - at < TAP_MS;
      letGo();
      if (!tapped) { tap.at = 0; return; }
      if (tap.at && e.timeStamp - tap.at < DOUBLE_MS && Math.hypot(x0 - tap.x, y0 - tap.y) < DOUBLE_PX) { tap.at = 0; now.current.reset(); }
      else tap = { at: e.timeStamp, x: x0, y: y0 };
    };

    let held = false;
    const down = (e: PointerEvent) => { if (e.pointerType === "mouse" && e.button === 0 && !onButton(e) && !onAxis(e)) { held = true; x = e.clientX; el.setPointerCapture(e.pointerId); now.current.read(null); } };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (held) { now.current.pan(e.clientX - x); x = e.clientX; } else now.current.read(onButton(e) || onAxis(e) ? null : e.clientX);
    };
    const up = (e: PointerEvent) => { if (e.pointerType === "mouse") held = false; };
    const out = (e: PointerEvent) => { if (e.pointerType === "mouse" && !held) now.current.read(null); };
    const twice = (e: MouseEvent) => { if (!onButton(e) && !onAxis(e)) now.current.reset(); };
    const wheel = (e: WheelEvent) => {
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!sideways && !full && !e.ctrlKey && !e.metaKey) return; // the page's
      e.preventDefault();
      const px = e.deltaMode === 1 ? 16 : 1;
      if (sideways) now.current.pan(-e.deltaX * px);
      else now.current.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * px)) * (e.ctrlKey ? 0.01 : 0.004)), e.clientX);
    };

    // Right-hand price axis strip: one-finger drag or mouse drag scales Y; double-tap / double-click resets Y only.
    const axisEl = axisBox?.current ?? null;
    let axisMode: "none" | "wait" | "drag" = "none";
    let axisY0 = 0, axisX0 = 0, axisAt = 0, axisTap = { at: 0, x: 0, y: 0 }, heldAxis = false;
    const axisClear = () => { axisMode = "none"; heldAxis = false; };

    const axisTouchStart = (e: TouchEvent) => {
      if (onButton(e)) return;
      if (e.touches.length > 1) { axisMode = "none"; return; } // let plot pinch take over
      const t = e.touches[0];
      axisMode = "wait"; axisX0 = t.clientX; axisY0 = t.clientY; axisAt = e.timeStamp;
      now.current.read(null);
    };
    const axisTouchMove = (e: TouchEvent) => {
      if (axisMode === "none") return;
      if (e.touches.length > 1) { axisMode = "none"; return; }
      if (e.cancelable) e.preventDefault();
      const t = e.touches[0];
      const dy = t.clientY - axisY0;
      if (axisMode === "wait") {
        if (Math.abs(dy) < SLOP && Math.abs(t.clientX - axisX0) < SLOP) return;
        axisMode = "drag";
        now.current.axisStart?.();
      }
      now.current.axisDrag?.(dy);
    };
    const axisTouchEnd = (e: TouchEvent) => {
      if (axisMode === "none") return;
      if (e.touches.length) { axisMode = "none"; return; }
      const tapped = axisMode === "wait" && e.timeStamp - axisAt < TAP_MS;
      axisMode = "none";
      if (!tapped) { axisTap.at = 0; return; }
      if (axisTap.at && e.timeStamp - axisTap.at < DOUBLE_MS && Math.hypot(axisX0 - axisTap.x, axisY0 - axisTap.y) < DOUBLE_PX) {
        axisTap.at = 0;
        now.current.resetY?.();
      } else {
        axisTap = { at: e.timeStamp, x: axisX0, y: axisY0 };
      }
    };
    const axisDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || onButton(e) || !axisEl) return;
      e.stopPropagation();
      heldAxis = true; axisY0 = e.clientY;
      axisEl.setPointerCapture(e.pointerId);
      now.current.read(null);
      now.current.axisStart?.();
    };
    const axisMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !heldAxis) return;
      e.stopPropagation();
      now.current.axisDrag?.(e.clientY - axisY0);
    };
    const axisUp = (e: PointerEvent) => { if (e.pointerType === "mouse") heldAxis = false; };
    const axisTwice = (e: MouseEvent) => {
      if (onButton(e)) return;
      e.stopPropagation();
      now.current.resetY?.();
    };

    const gone = () => { held = false; axisClear(); letGo(); };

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
    if (axisEl) {
      axisEl.addEventListener("touchstart", axisTouchStart, { passive: true });
      axisEl.addEventListener("touchmove", axisTouchMove, hard);
      axisEl.addEventListener("touchend", axisTouchEnd);
      axisEl.addEventListener("touchcancel", gone);
      axisEl.addEventListener("pointerdown", axisDown);
      axisEl.addEventListener("pointermove", axisMove);
      axisEl.addEventListener("pointerup", axisUp);
      axisEl.addEventListener("pointercancel", axisUp);
      axisEl.addEventListener("dblclick", axisTwice);
    }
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
      if (axisEl) {
        axisEl.removeEventListener("touchstart", axisTouchStart);
        axisEl.removeEventListener("touchmove", axisTouchMove);
        axisEl.removeEventListener("touchend", axisTouchEnd);
        axisEl.removeEventListener("touchcancel", gone);
        axisEl.removeEventListener("pointerdown", axisDown);
        axisEl.removeEventListener("pointermove", axisMove);
        axisEl.removeEventListener("pointerup", axisUp);
        axisEl.removeEventListener("pointercancel", axisUp);
        axisEl.removeEventListener("dblclick", axisTwice);
      }
      window.removeEventListener("blur", gone);
    };
  }, [box, axisBox, full]);
}
