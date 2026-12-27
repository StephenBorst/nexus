// A recorded series read that never turns a failure into data (silent-error sweep, borst 2026-12-06).
// The scoreboard build and the parity events used to read their KV series with `catch { return []; }`: a KV hiccup
// mid-build silently dropped a coin's series, the board was built and SERVED on fewer events, and parity read "no graded events" (a false DRIFT alarm). Now:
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

/**
 * The same rule for a stored JSON document (not a list). absent → `empty`; a get that fails twice, or a value that
 * isn't JSON or fails `isShape`, throws SeriesUnread. For read-modify-write paths: a write built on a misread `{}`
 * would replace the whole stored document.
 */
export async function readJsonStrict(kv, key, { empty = null, isShape = () => true, retries = 1 } = {}) {
  let raw, lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try { raw = await kv.get(key); lastErr = null; break; } catch (e) { lastErr = e; }
  }
  if (lastErr) throw new SeriesUnread(key, String(lastErr?.message || lastErr).slice(0, 80));
  if (raw == null || raw === "") return empty;
  let v;
  try { v = JSON.parse(raw); } catch { throw new SeriesUnread(key, "corrupt: not JSON"); }
  if (v == null) return empty;
  if (!isShape(v)) throw new SeriesUnread(key, "corrupt: wrong shape");
  return v;
}

/**
 * Save one value, once more after a pause if storage refused it. KV takes one write a second per key: two results of one
 * wallet settling in the same run used to lose the second one's alert to that limit. Throws when the second try fails too.
 */
export async function putAgain(kv, key, value, opts, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pauseMs = 1100 } = {}) {
  try { return await kv.put(key, value, opts); }
  catch { await sleep(pauseMs); return kv.put(key, value, opts); }
}

/** The stored text, or null when there is none. Asked twice; a read that fails both times throws SeriesUnread. */
export async function getStrict(kv, key) {
  try { return await kv.get(key); } catch { /* once more */ }
  try { return await kv.get(key); } catch (e) { throw new SeriesUnread(key, String(e?.message || e).slice(0, 80)); }
}
