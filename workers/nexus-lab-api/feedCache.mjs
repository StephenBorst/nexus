// ── The whole feed's stored copy (2027-01-02) ─────────────────────────────────────────────────────────────────────
// GET /feed rebuilt ~555 KB from every wallet's record for every visitor (~1.1 s). Now one copy is kept for a minute, in the
// first page's pattern (swrCache.mjs): under 30 s old = served as is; under 60 s = served, and rebuilt behind the visitor;
// older = rebuilt while they wait. Never older than 60 s: the page reads the whole feed once per visit, so nothing would
// correct an older one, and KV itself can already be a minute behind in another location.
//
// A call just posted is never missing for whoever posted it: a save that changes what the public sees stamps
// FEED_CHANGED_KEY, and for FEED_MAX_MS after a stamp every read is built fresh and nothing is stored. A copy can't outlive
// FEED_MAX_MS either, so by the time the window ends every copy from before the change is dead. No key has to be deleted (a
// rebuild already running would put the old copy back). Grades, agent trades and resolutions don't stamp: up to 60 s behind.
//
// Writes: at most one copy per FEED_FRESH_MS per running worker, plus its refresh marker, and one stamp per public change.
import { swrServe } from "./swrCache.mjs";

export const FEED_FULL_KEY = "feed:full:v1";
export const FEED_CHANGED_KEY = "feed:changed:v1";
export const FEED_FRESH_MS = 30_000;
export const FEED_MAX_MS = 60_000;

/** What the public feed shows of a saved record: a save that leaves this alone doesn't stamp. Fields in name order: a re-save moves them around. */
export const publicCalls = (theses) => JSON.stringify((theses || []).filter((t) => t?.isPublic === true && !t.duplicateOf)
  .map((t) => Object.keys(t).sort().map((k) => [k, t[k]])));

/** Something a visitor sees in the feed was just saved. Called AFTER the save. Best-effort: a lost stamp = up to 60 s behind, never a failed save. */
export async function stampFeedChanged(kv, now = Date.now()) {
  try { await kv.put(FEED_CHANGED_KEY, String(now), { expirationTtl: 3600 }); }
  catch (e) { console.error("[feed] change not stamped:", String(e?.message || e)); }
}

/** True when no public change is recent enough to be missing from a copy. An unread stamp counts as a change. */
async function settled(kv, now) {
  try { const at = await kv.get(FEED_CHANGED_KEY); return at == null || now - Number(at) >= FEED_MAX_MS; }
  catch { return false; }
}

const lastStored = new WeakMap(); // the KV binding → the age of the last copy this running worker stored

/**
 * The whole feed's rows. `build(missed)` reads them all; anything it couldn't read is pushed on `missed`, and that answer goes
 * to this visitor only: it is never stored as everyone's.
 */
export async function wholeFeed({ kv, build, now = Date.now, waitUntil = null }) {
  if (!(await settled(kv, now()))) return build([]);
  const { body } = await swrServe({
    kv, key: FEED_FULL_KEY, now: now(), freshMs: FEED_FRESH_MS, maxStaleMs: FEED_MAX_MS, ttlS: FEED_MAX_MS / 1000, waitUntil,
    compose: async () => {
      const builtAt = now(), missed = []; // its age counts from before the first read, not from the end of the build
      return { v: 1, builtAt, feed: await build(missed), missed: missed.length };
    },
    keep: (o) => {
      if (!o.feed.length || o.missed || o.builtAt - (lastStored.get(kv) ?? -Infinity) < FEED_FRESH_MS) return false;
      lastStored.set(kv, o.builtAt);
      return true;
    },
  });
  return body.feed;
}
