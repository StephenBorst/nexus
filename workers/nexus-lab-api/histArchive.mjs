// ── The hourly history, kept (retention fix, borst 2026-12-22) ───────────────────────────────────────────
// Every recorded series ({oi,candle,basis,cvd,spotcvd,liq,sm}:hist:*) is a rolling window: its writer keeps the newest
// 2,200 rows (~91 days) and deletes the rest. The scoreboard re-derives every read's record SINCE REGISTRATION from those
// rows on each rebuild, so once a row (or the 30 days of look-back an event needs) rolled off, a settled event vanished,
// moved, or one that never fired appeared, and the random entries it is compared with changed too. Nothing said so.
//
// Now a job copies every row into quarter chunks that are never trimmed, and every reader that grades, judges or trades a
// registered read gets archive + window as ONE series (`historyReader`). The writers and the window are untouched, so
// everything that means "the last ~90 days" (funding percentiles, backtests, the public history routes) reads as before.
//
//   histarc:{hotKey}:{2026Q4}   rows as recorded. A stored row is never rewritten or dropped, only added to.
//   histarc:manifest:v1         { at, series: { hotKey: { from, to, n, chunks: { "2026Q4": n } } } }, written LAST.
//
// The window overlaps the archive by ~90 days, so a missed run, or many, loses nothing: the next one catches up.
// The reader fails closed: a listed chunk that is absent, short or unreadable, or a hole between archive and window,
// THROWS SeriesUnread (the scoreboard then keeps its last good board), never a shorter history.
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { READ_SERIES } from "./registeredReadLive.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";
import { HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { LOCK_KEYS } from "./lock.mjs";

export const ARCHIVE_PREFIX = "histarc:";
export const MANIFEST_KEY = "histarc:manifest:v1";
export const ARCHIVE_RUN_MINUTE = 35;            // away from :17, :29, :41, :47, :49, :51, :53
export const ARCHIVE_EVERY_MS = 6 * 3600_000;
const DUE_SLACK_MS = 30 * 60_000;

/** Every series the scoreboard loads: the 11 main-card coins + the holdout (SUI is on both lists), all READ_SERIES. */
export const ARCHIVE_COINS = Object.freeze([...new Set([...BASKET_COINS, ...HOLDOUT_COINS])]);
export const ARCHIVE_KEYS = Object.freeze(ARCHIVE_COINS.flatMap((c) => Object.values(READ_SERIES).map((keyOf) => keyOf(c))));

const isDoc = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isManifest = (v) => isDoc(v) && isDoc(v.series);
export const chunkOf = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`; };
const chunkStart = (id) => Date.UTC(Number(id.slice(0, 4)), (Number(id.slice(5)) - 1) * 3, 1);
export const chunkKey = (hotKey, id) => `${ARCHIVE_PREFIX}${hotKey}:${id}`;
const tOf = (r) => Number(r?.t);

/**
 * Stored rows + the rows not stored yet, in the order they were recorded. A row is "stored" only if it is identical: an
 * hour can hold two different rows (PUMP's 2026-08-29 bars: a partial one, then the full one) and readers that take the
 * last one in an hour must find both, in that order. Only rows older than the stored ones (a backfill) cause a sort.
 */
export function mergeRows(stored, incoming) {
  const have = new Set(stored.map((r) => JSON.stringify(r)));
  const fresh = incoming.filter((r) => { const k = JSON.stringify(r); return Number.isFinite(tOf(r)) && !have.has(k) && have.add(k); });
  if (!fresh.length) return { rows: stored, added: 0 };
  const rows = [...stored, ...fresh];
  const lastStored = stored.length ? Math.max(...stored.map(tOf)) : -Infinity;
  if (fresh.some((r) => tOf(r) < lastStored)) rows.sort((a, b) => tOf(a) - tOf(b)); // stable: same-hour order is kept
  return { rows, added: fresh.length };
}

async function readManifest(kv) {
  return (await readJsonStrict(kv, MANIFEST_KEY, { empty: null, isShape: isManifest })) || { at: 0, series: {} };
}

async function readChunk(kv, hotKey, id, atLeast) {
  const rows = await readSeriesStrict(kv, chunkKey(hotKey, id));
  if (rows.length < atLeast) throw new SeriesUnread(hotKey, `archive ${id} holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

/** Copy one series' new rows into its chunks; returns its manifest entry. Throws on anything it can't read. */
async function archiveSeries(kv, hotKey, prev) {
  const hot = await readSeriesStrict(kv, hotKey);
  const chunks = { ...(prev?.chunks || {}) };
  const byChunk = new Map();
  for (const r of hot) {
    if (!Number.isFinite(tOf(r))) continue;
    const id = chunkOf(tOf(r));
    if (!byChunk.has(id)) byChunk.set(id, []);
    byChunk.get(id).push(r);
  }
  let added = 0, from = prev?.from ?? null, to = prev?.to ?? null;
  for (const [id, incoming] of byChunk) {
    const m = mergeRows(await readChunk(kv, hotKey, id, chunks[id] || 0), incoming);
    if (m.added) await kv.put(chunkKey(hotKey, id), JSON.stringify(m.rows));
    added += m.added;
    chunks[id] = m.rows.length;
    for (const r of m.rows) { const t = tOf(r); if (from == null || t < from) from = t; if (to == null || t > to) to = t; }
  }
  return { entry: from == null ? null : { from, to, n: Object.values(chunks).reduce((a, n) => a + n, 0), chunks }, added };
}

/**
 * One run (hourly at :35; does the work every 6h, and at the next :35 after a run that failed). A series that can't be read or written keeps its old
 * entry, is named in `failed`, and never stops the others. `ok` = every series was archived: only then is the job stamped.
 */
export async function runHistArchive(env, { now = Date.now(), lock, keys = ARCHIVE_KEYS } = {}) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  if (typeof lock !== "function") throw new Error("runHistArchive needs the NexusLock lease");
  return lock(LOCK_KEYS.histArchive(), async () => {
    const manifest = await readManifest(kv);
    if (now - (manifest.at || 0) < ARCHIVE_EVERY_MS - DUE_SLACK_MS) return { skipped: "not due", ok: true };
    const series = { ...manifest.series }, failed = [];
    let added = 0;
    for (const key of keys) {
      try {
        const r = await archiveSeries(kv, key, series[key]);
        if (r.entry) series[key] = r.entry;
        added += r.added;
      } catch (e) { failed.push(`${key}: ${String(e?.message || e).slice(0, 120)}`); }
    }
    // `at` moves only on a complete run, so a run with a failure is tried again the next hour.
    await kv.put(MANIFEST_KEY, JSON.stringify({ at: failed.length ? manifest.at || 0 : now, series }));
    return { ok: failed.length === 0, series: keys.length, added, failed };
  });
}

/**
 * A strict series reader over archive + window. One per run: the manifest is read once.
 *   const read = historyReader(kv); await read("oi:hist:PERP_BTC_USDC") → rows
 * While nothing has rolled off, or before a series was ever archived, the rows are the stored window exactly.
 */
export function historyReader(kv) {
  let manifest = null;
  const unarchived = [];
  const read = async (hotKey) => {
    manifest ||= readManifest(kv);
    const [m, hot] = await Promise.all([manifest, readSeriesStrict(kv, hotKey)]);
    const entry = m.series[hotKey];
    if (!entry) { if (hot.length) unarchived.push(hotKey); return hot; }
    const start = hot.length ? tOf(hot[0]) : Infinity;
    if (entry.to < start) throw new SeriesUnread(hotKey, `history_gap: archived to ${new Date(entry.to).toISOString()}, window starts ${hot.length ? new Date(start).toISOString() : "nowhere (empty)"}`);
    if (!(entry.from < start)) return hot;
    const ids = Object.keys(entry.chunks).filter((id) => chunkStart(id) < start).sort();
    const parts = await Promise.all(ids.map((id) => readChunk(kv, hotKey, id, entry.chunks[id])));
    return [...parts.flat().filter((r) => tOf(r) < start), ...hot];
  };
  /** What the scoreboard serves about it: series read without an archive yet (normal only until the first run). */
  read.status = async () => { const m = await (manifest ||= readManifest(kv)); return { archivedAt: m.at ? new Date(m.at).toISOString() : null, series: Object.keys(m.series).length, unarchived: [...unarchived].sort() }; };
  return read;
}
