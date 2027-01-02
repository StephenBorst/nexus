// ── The Lab feed (borst 2026-12-10, Live Spine phase 1, $0): one store for the Lab's public boards ─────────────────────
// Before: every Lab component ran its own setInterval over its own URL (the Wire's URL alone was polled by the Wire, the
// status bar and the paper toasts), kept polling in a hidden tab, refreshed nothing when the phone came back, and showed
// no age for most sources. Now one store per page:
//   • one request per URL in flight, one timer per URL (the shortest interval any watcher asked for);
//   • a hidden tab fetches nothing; coming back (visibilitychange, the Android `resume` event, `online`, or the app's
//     resume reconnect calling wake()) refreshes every watched URL at once, so the screen is current the moment it shows;
//     The one exception: a watcher's `whileHidden()`, asked on every tick, may keep its URL read (LiveAlerts, for a person
//     who turned browser notifications on);
//   • the last good copy is drawn at once from this device (lastCopy.mjs) and marked as a copy with its own age;
//   • a failed read never replaces data: the old data stays, marked "couldn't refresh", and a source that never read
//     says "unread" (never empty, never 0).
// Spine S2 (borst 2026-12-11): the coin paper card, the drawer's Inspector sections, the raw market table and /proof read
// through here too. Each watcher may name its own saved-copy key (every key gets the good read) and a `stamp` for a body
// that carries its build time under another name (the scoreboard's `asOf`); a failed refresh is said at once
// ("couldn’t refresh, retrying"), and after STALE_INTERVALS of failures as not refreshing.
// Spine S3 (borst 2026-12-11): a source may speak a conditional protocol: `request(prevData)` builds the URL to ask with
// (the etags this device holds) and `merge(prevData, status, body)` turns the reply into the next data (304 = the held
// data, unchanged; null = a failed read). /lab/snapshot uses it (labSnapshot.mjs).
// Pure apart from what is injected (fetch, clock, storage, timers, visibility); tested (labFeed.test.mjs).

import { readLastCopy, writeLastCopy } from "./lastCopy.mjs";

/** A refresh on wake skips a URL read this recently (a resume right after a read doesn't double-fetch). */
export const WAKE_MIN_AGE_MS = 5_000;
/** A live source with no good read for this many of its intervals is shown as not refreshing. */
export const STALE_INTERVALS = 3;
/** One hung read must not block every later retry: abort (and stop waiting) after this long. */
export const FETCH_TIMEOUT_MS = 15_000;
/** `chase` watchers: the server may answer with an old copy while it rebuilds behind the visitor (swrCache.mjs). The gaps
 *  before asking again, instead of showing that copy for a whole interval. Both spent = wait for the normal timer. */
export const CHASE_MS = Object.freeze([8_000, 20_000]);

/**
 * @param {{ fetchImpl?: typeof fetch, now?: () => number, storage?: any, setTimer?: Function, clearTimer?: Function, later?: Function,
 *           isHidden?: () => boolean }} [deps]
 */
export function createLabFeed({
  fetchImpl = (...a) => globalThis.fetch(...a),
  now = () => Date.now(),
  storage,
  setTimer = (fn, ms) => setInterval(fn, ms),
  clearTimer = (id) => clearInterval(id),
  later = (fn, ms) => setTimeout(fn, ms),
  isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden",
} = {}) {
  /** url → { data, builtAt, receivedAt, source: "live"|"copy", failedAt, everyMs } */
  const entries = new Map();
  /** url → [{ everyMs, copyKey, valid, stamp }] */
  const watchers = new Map();
  const timers = new Map(); // url → { id, everyMs }
  const inflight = new Map(); // url → Promise
  const listeners = new Set();
  const chases = new Map(); // url → { n, waiting }: re-reads spent on the old copy now shown
  let version = 0;

  const emit = () => { version++; for (const l of [...listeners]) { try { l(); } catch { /* a listener's error is its own */ } } };
  const validOf = (url) => {
    const ws = watchers.get(url) || [];
    return (b) => ws.every((w) => !w.valid || w.valid(b));
  };
  const copyKeysOf = (url) => [...new Set((watchers.get(url) || []).map((w) => w.copyKey).filter(Boolean))];
  /** The body's own build time: a watcher's `stamp` (e.g. the scoreboard's ISO `asOf`), else a numeric `builtAt`. */
  const builtAtOf = (url, body) => {
    for (const w of watchers.get(url) || []) {
      if (!w.stamp) continue;
      try { const t = w.stamp(body); if (Number.isFinite(t)) return t; } catch { /* no stamp */ }
    }
    return Number.isFinite(body?.builtAt) ? body.builtAt : null;
  };
  const intervalOf = (url) => Math.min(...(watchers.get(url) || []).map((w) => w.everyMs));
  /** Nothing to read for now: the tab is hidden and no watcher of this URL has a reason to go on (`whileHidden`). */
  const paused = (url) => isHidden() && !(watchers.get(url) || []).some((w) => w.whileHidden?.());
  /** The conditional protocol for a URL: the first watcher that names one (one protocol per URL). */
  const protoOf = (url) => (watchers.get(url) || []).find((w) => w.request && w.merge) || null;

  /** A live reply built over two intervals ago (or over `chase` ms, when a watcher gives a number): ask again shortly (CHASE_MS), then leave it to the timer. */
  function chase(url, builtAt) {
    const wanted = (watchers.get(url) || []).filter((w) => w.chase);
    const c = chases.get(url) || { n: 0, waiting: false };
    const oldAfter = Math.min(...wanted.map((w) => (typeof w.chase === "number" ? w.chase : 2 * intervalOf(url))));
    if (!wanted.length || !Number.isFinite(builtAt) || now() - builtAt <= oldAfter) { c.n = 0; return; }
    if (c.waiting || c.n >= CHASE_MS.length) return;
    const ms = CHASE_MS[c.n];
    c.n += 1; c.waiting = true;
    chases.set(url, c);
    later(() => { c.waiting = false; if (watchers.get(url)?.length && !paused(url)) refresh(url); }, ms);
  }

  function refresh(url) {
    if (inflight.has(url)) return inflight.get(url);
    const valid = validOf(url);
    const proto = protoOf(url);
    const held = entries.get(url)?.data ?? null;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timer = null;
    const timedOut = new Promise((resolve) => { timer = setTimeout(() => { try { ctrl?.abort(); } catch { /* already done */ } resolve(null); }, FETCH_TIMEOUT_MS); });
    const p = Promise.race([Promise.resolve()
      .then(() => fetchImpl(proto ? proto.request(held) : url, ctrl ? { signal: ctrl.signal } : undefined))
      .then(async (r) => {
        if (!r) return null;
        if (!proto) return r.ok ? r.json() : null;
        if (r.status === 304) return proto.merge(held, 304, null);
        if (!r.ok) return null;
        return proto.merge(held, r.status, await r.json());
      })
      .catch(() => null), timedOut])
      .then((body) => {
        if (timer) clearTimeout(timer);
        inflight.delete(url);
        const prev = entries.get(url) || null;
        const t = now();
        if (body != null && valid(body)) {
          const builtAt = builtAtOf(url, body);
          entries.set(url, { data: body, builtAt, receivedAt: t, source: "live", failedAt: null });
          chase(url, builtAt);
          if (Number.isFinite(builtAt)) {
            const saved = Number.isFinite(body?.builtAt) ? body : { ...body, builtAt };
            for (const key of copyKeysOf(url)) writeLastCopy(key, saved, { valid, storage });
          }
        } else {
          // never replace what was read: keep it, mark the failure
          entries.set(url, { ...(prev || { data: null, builtAt: null, receivedAt: null, source: null }), failedAt: t });
        }
        emit();
        return entries.get(url).data;
      });
    inflight.set(url, p);
    return p;
  }

  function resetTimer(url) {
    const old = timers.get(url);
    if (!watchers.get(url)?.length) { if (old) { clearTimer(old.id); timers.delete(url); } return; }
    const everyMs = intervalOf(url);
    if (old && old.everyMs === everyMs) return;
    if (old) clearTimer(old.id);
    const id = setTimer(() => { if (!paused(url)) refresh(url); }, everyMs);
    timers.set(url, { id, everyMs });
  }

  return {
    /**
     * Watch a URL. The first watcher draws the stored copy (if any) and reads it now.
     * @param {string} url
     * @param {{ everyMs?: number, copyKey?: string|null, valid?: ((b: any) => boolean)|null,
     *           stamp?: ((b: any) => number)|null, request?: ((held: any) => string)|null,
     *           merge?: ((held: any, status: number, body: any) => any)|null, chase?: boolean|number,
     *           whileHidden?: (() => boolean)|null }} [o]
     * @returns {() => void} unwatch
     */
    watch(url, { everyMs = 60_000, copyKey = null, valid = null, stamp = null, request = null, merge = null, chase: wantsChase = false, whileHidden = null } = {}) {
      const w = { everyMs, copyKey, valid, stamp, request, merge, chase: wantsChase, whileHidden };
      const list = watchers.get(url) || [];
      watchers.set(url, [...list, w]);
      if (!entries.has(url) && copyKey) {
        const copy = readLastCopy(copyKey, { now: now(), valid: validOf(url), storage });
        if (copy) { entries.set(url, { data: copy, builtAt: copy.builtAt, receivedAt: null, source: "copy", failedAt: null }); emit(); }
      }
      resetTimer(url);
      const e = entries.get(url);
      if ((!e || e.source !== "live" || now() - (e.receivedAt ?? 0) >= everyMs) && !paused(url)) refresh(url);
      return () => {
        const cur = watchers.get(url) || [];
        const i = cur.indexOf(w);
        if (i >= 0) cur.splice(i, 1);
        if (!cur.length) watchers.delete(url);
        resetTimer(url);
      };
    },
    /** The current read of a URL (undefined = never asked). */
    get(url) { return entries.get(url); },
    /** Refresh one URL now (shared with any read already in flight). */
    refresh,
    /** The page is visible again (or back online, or the app resumed): refresh what's watched and not just read. */
    wake() {
      if (isHidden()) return;
      const t = now();
      for (const url of watchers.keys()) {
        const e = entries.get(url);
        if (!e || e.source !== "live" || e.failedAt != null || t - (e.receivedAt ?? 0) >= WAKE_MIN_AGE_MS) refresh(url);
      }
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    version: () => version,
    /** Tests only: the URLs with a timer and their interval. */
    _timers: () => Object.fromEntries([...timers].map(([u, t]) => [u, t.everyMs])),
  };
}

const ago = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
};

/**
 * How old a source is, in words for the screen. The age is the data's own (`builtAt` when the server stamps one, else
 * when this device read it), never the time of the last poll.
 * @returns {{ state: "reading"|"unread"|"copy"|"live"|"retrying"|"stale", text: string }}
 */
export function feedAge(entry, { everyMs = 60_000, now = Date.now() } = {}) {
  if (!entry || (entry.data == null && entry.failedAt == null)) return { state: "reading", text: "reading…" };
  if (entry.data == null) return { state: "unread", text: "unread right now" };
  const at = entry.builtAt ?? entry.receivedAt;
  const age = at == null ? null : ago(now - at);
  if (entry.source === "copy") {
    return { state: "copy", text: `saved copy from ${age} ago${entry.failedAt != null ? " · couldn’t refresh" : ""}` };
  }
  const lastGood = entry.receivedAt ?? 0;
  const notRefreshing = entry.failedAt != null && entry.failedAt > lastGood && now - lastGood >= STALE_INTERVALS * everyMs;
  if (notRefreshing) return { state: "stale", text: `updated ${age} ago · couldn’t refresh` };
  const when = age === "0s" || age == null ? "updated now" : `updated ${age} ago`;
  // the last read failed but the data is still young: said at once, never silent
  if (entry.failedAt != null && entry.failedAt > lastGood) return { state: "retrying", text: `${when} · couldn’t refresh, retrying` };
  return { state: "live", text: when };
}
