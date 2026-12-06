// A recorded series read that never turns a failure into data (silent-error sweep, borst 2026-12-06).
// The scoreboard build and the parity events used to read their KV series with `catch { return []; }`: a KV hiccup
// mid-build silently dropped a coin's series, the board was built and SERVED on fewer events (stages could move, and
// the watcher would then record a promotion lock), and parity read "no graded events" (a false DRIFT alarm). Now:
//   key absent            → []   (a series not recorded yet is genuinely empty)
//   get fails (twice)     → throws `series_unread`
//   not JSON / not a list → throws `series_corrupt`
// The callers turn a throw into "unread": the scoreboard keeps serving its last good build, parity has no verdict.

export class SeriesUnread extends Error {
  constructor(key, why) { super(`series_unread: ${key} (${why})`); this.key = key; }
}

/** @returns {Promise<any[]>} */
export async function readSeriesStrict(kv, key, { retries = 1 } = {}) {
  let raw, lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try { raw = await kv.get(key); lastErr = null; break; } catch (e) { lastErr = e; }
  }
  if (lastErr) throw new SeriesUnread(key, String(lastErr?.message || lastErr).slice(0, 80));
  if (raw == null || raw === "") return [];
  let v;
  try { v = JSON.parse(raw); } catch { throw new SeriesUnread(key, "series_corrupt: not JSON"); }
  if (!Array.isArray(v)) throw new SeriesUnread(key, "series_corrupt: not a list");
  return v;
}
