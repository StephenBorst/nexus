// Paper toasts (borst 2026-12-06): which of the Wire's newest paper events are NEW since this page last read it. The first
// read is the baseline (no toasts), so opening the Lab never fires a burst. Pure, tested (paperToasts.test.mjs).
export const TOAST_MS = 6000;
export const TOAST_MAX = 3;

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
