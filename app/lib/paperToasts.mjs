// Paper toasts (borst 2026-12-06): which of the Wire's newest paper events are NEW since this page last read it. The first
// read is the baseline (no toasts), so opening the Lab never fires a burst. Pure, tested (paperToasts.test.mjs).
// Two at most, each leaving on its own clock, or on a sideways swipe, or on its × (borst 2026-12-24).
export const TOAST_MS = 6000;
export const TOAST_MAX = 2;

/** One event's identity: read + kind + coin + time. */
export const toastKey = (e) => `${e?.axis}|${e?.kind}|${e?.coin}|${e?.t}`;

/**
 * @param {any[]} events the Wire's `paperRecent` (newest first)
 * @param {Set<string> | null} seen what this page already showed; null = first read (baseline)
 * @returns {{ fresh: any[], next: Set<string> }} fresh = new events, newest first, at most TOAST_MAX
 */
export function newToasts(events, seen) {
  const list = Array.isArray(events) ? events.filter((e) => e && e.axis && e.t) : [];
  const next = new Set(seen || []);
  const fresh = [];
  for (const e of list) {
    const k = toastKey(e);
    if (!next.has(k)) { next.add(k); if (seen) fresh.push(e); }
  }
  return { fresh: fresh.slice(0, TOAST_MAX), next };
}

// ── The swipe ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Past this many px a finger is moving the toast, so letting go is never read as a tap on it. */
export const SWIPE_SLOP = 8;
/** Let go this far across (a share of the toast's width), or flick it at this speed, and it leaves. */
export const SWIPE_SHARE = 0.35;
export const SWIPE_FLICK = 0.5; // px per ms

/** Which way a released toast leaves: 1 right, -1 left, 0 = it settles back. */
export function swipeAway({ dx, ms, width }) {
  const d = Number(dx) || 0, a = Math.abs(d);
  if (a <= SWIPE_SLOP) return 0;
  const flick = Number(ms) > 0 && a / Number(ms) >= SWIPE_FLICK && a >= 24;
  return flick || a >= (Number(width) > 0 ? Number(width) : 320) * SWIPE_SHARE ? Math.sign(d) : 0;
}
