// ── The scoreboard is built on a cron, never because a visitor asked (2026-11-13; cron only since 2026-12-24) ──
// GET /intel/axis-backtest used to rebuild the whole scorecard (every registered read × every coin, random baselines,
// holdout line, studies) for a visitor: first inside the request, later behind it when the hourly run was missed. A
// request has 30 s of CPU, the full rebuild takes 20 s+ on the clock and grows with the history we keep, and everything
// hangs off this payload (/proof, /calls/pulse, the Wire, the table, the paid feed's gate).
//
// Now only two crons build it: SCOREBOARD_CRON every hour, and SCOREBOARD_CATCHUP_CRON 40 minutes later, which builds
// only when the hourly run was missed or a deploy just changed the cache key. Both run hourly, so each has 15 min of CPU.
// A request only reads KV: the served copy, else the last good one, else the last board any version built, both marked
// `stale`. With nothing stored it says so (the route answers 503), it never builds.
//
// Pure apart from the injected KV and builder; tested in scoreboardCache.test.mjs.

export const SCOREBOARD_REBUILD_MINUTE = 53;     // away from :17 (hourly jobs), :41 (tape) and :47 (judge)
// Its own trigger in wrangler.toml, not a branch of the minute cron (2026-12-22): Cloudflare allows a cron that runs at
// most hourly 15 min of CPU, one that runs more often 30 s.
export const SCOREBOARD_CRON = `${SCOREBOARD_REBUILD_MINUTE} * * * *`;
export const SCOREBOARD_CATCHUP_MINUTE = 33;
export const SCOREBOARD_CATCHUP_CRON = `${SCOREBOARD_CATCHUP_MINUTE} * * * *`;
/** At :33 a healthy board is ~40 min old. Older than this = the :53 run was missed. */
export const SCOREBOARD_CATCHUP_AFTER_MS = 50 * 60_000;
export const SCOREBOARD_TTL_S = 2 * 3600;        // outlives one missed hourly build
export const SCOREBOARD_LASTGOOD_TTL_S = 24 * 3600;

export const lastGoodKey = (key) => `${key}:lastgood`;
/** The last board built, whatever its cache version: what a visitor sees between a deploy that bumps the key and its first build. */
export const ANY_LAST_GOOD_KEY = "axisbt:lastgood:any";

async function getJson(kv, key) {
  try { const raw = await kv.get(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

/** Build and store: the served copy and the last-good copies. Throws if the build throws (nothing is written). Crons only. */
export async function rebuildScoreboard(kv, key, build) {
  const out = await build();
  const body = JSON.stringify(out);
  await kv.put(key, body, { expirationTtl: SCOREBOARD_TTL_S });
  for (const k of [lastGoodKey(key), ANY_LAST_GOOD_KEY]) {
    try { await kv.put(k, body, { expirationTtl: SCOREBOARD_LASTGOOD_TTL_S }); } catch { /* best-effort */ }
  }
  return out;
}

/** Does the catch-up run have work: no copy under this version's key, or one the hourly run should have replaced. */
export async function catchupDue(kv, key, now = Date.now()) {
  const age = now - Date.parse((await getJson(kv, key))?.asOf || "");
  return !(age <= SCOREBOARD_CATCHUP_AFTER_MS);
}

/** What a request gets. Reads KV only: it takes no builder, so no request can start a rebuild. Throws when nothing is stored. */
export async function serveScoreboard(kv, key, { now = Date.now() } = {}) {
  const cached = await getJson(kv, key);
  if (cached) return cached;
  for (const k of [lastGoodKey(key), ANY_LAST_GOOD_KEY]) {
    const last = await getJson(kv, k);
    if (!last) continue;
    const mins = Math.round((now - Date.parse(last.asOf || "")) / 60_000);
    return { ...last, stale: true, staleReason: `waiting for the next scheduled build: this copy was built ${Number.isFinite(mins) ? `${mins} min` : "a while"} ago` };
  }
  throw new Error(`no stored scoreboard could be read; it is built on a schedule, at :${SCOREBOARD_CATCHUP_MINUTE} or :${SCOREBOARD_REBUILD_MINUTE} past the hour`);
}
