// gpos:hlfund:* — Hyperliquid's settled funding + premium, 90 days back and kept current (borst 2026-12-24).
// RECORDING ONLY, like the rest of gpos:*: no registered read, bot, grader or archive job reads it (test-pinned).
//
//   gpos:hlfund:{COIN}:{2026Q4}   [{ t, rate, premium }]   one row an hour, never trimmed; t = Hyperliquid's settlement time
//   gpos:hlfund:state:v1          per coin: what each chunk holds, the last row, when it was last tried. Written LAST.
//
// Its own series, beside gpos:hl: that one holds the rate being charged when we looked, this one the rate that was paid.
//
// A trickle, never a burst. Hyperliquid allows 1,200 weight a minute per IP (ours is shared with other Workers), and a
// fundingHistory page costs 20 + 1 per 20 rows: 45 when full. 90 days = 2,160 rows = 5 pages of at most 500. So a run asks
// at most PAGES_PER_RUN pages, one at a time, PAGE_GAP_MS apart (225 weight): one coin's whole history, three runs an hour,
// all 19 coins in about 6½ hours. After that a coin is asked once a day (~21 weight), which also refills any outage.
//
// A failed page ends the run and is not retried there: what arrived is kept, and the coin tried longest ago goes first next
// time, so one coin's failure never blocks the others. Each chunk is written once a run (KV reads can lag a write by ~60 s).
import { OKX_OI_COINS } from "./okxOi.mjs";
import { chunkOf } from "./histArchive.mjs";
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { LOCK_KEYS } from "./lock.mjs";

const H = 3600_000, DAY = 24 * H;
export const HL_INFO_URL = "https://api.hyperliquid.xyz/info";
export const HLFUND_STATE_KEY = "gpos:hlfund:state:v1";
export const hlFundKey = (coin, chunk) => `gpos:hlfund:${coin}:${chunk}`;
export const HLFUND_RUN_MINUTES = Object.freeze([14, 32, 56]);   // clear of the gpos, OKX and scoreboard minutes
export const BACKFILL_DAYS = 90;                                 // the depth OKX's own funding history has
export const PAGE_ROWS = 500;                                    // Hyperliquid's cap: a full page means there is more
export const PAGES_PER_RUN = 5, PAGE_GAP_MS = 2_500;
export const REFRESH_MS = DAY;
const TIMEOUT_MS = 8_000;

const num = (v) => { if (v == null || v === "") return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
const kvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;
const readState = (kv) => readJsonStrict(kv, HLFUND_STATE_KEY, { empty: { at: null, coins: {} }, isShape: (v) => !!v?.coins });

/** One page → rows ascending, or null if any row isn't this coin's settled funding: a half-read page would leave a silent hole. */
export function hlFundingRows(page, coin, now) {
  if (!Array.isArray(page)) return null;
  const rows = page.map((r) => ({ t: num(r?.time), rate: num(r?.fundingRate), premium: num(r?.premium), ok: r?.coin === coin }));
  if (rows.some((r) => !r.ok || !(r.t > 0) || r.t > now || r.rate == null)) return null;
  return rows.map(({ t, rate, premium }) => ({ t, rate, premium })).sort((a, b) => a.t - b.t);
}

/** One chunk, never shorter than what we know was stored: a short read would lose the rest at the next write. */
async function readChunk(kv, coin, id, atLeast) {
  const rows = await readSeriesStrict(kv, hlFundKey(coin, id));
  if (rows.length < atLeast) throw new SeriesUnread(hlFundKey(coin, id), `holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

/** Add rows to their quarters, oldest first. A stored hour is never rewritten. Moves `s` on only past what is stored. */
async function store(kv, coin, s, rows) {
  const byChunk = new Map();
  for (const r of rows) { const id = chunkOf(r.t); byChunk.set(id, [...(byChunk.get(id) || []), r]); }
  let added = 0;
  for (const [id, incoming] of byChunk) {
    const old = await readChunk(kv, coin, id, s.chunks[id] || 0);
    const have = new Set(old.map((r) => Math.floor(r.t / H))), fresh = incoming.filter((r) => !have.has(Math.floor(r.t / H)));
    const all = fresh.length ? [...old, ...fresh].sort((a, b) => a.t - b.t) : old;
    if (fresh.length) await kv.put(hlFundKey(coin, id), JSON.stringify(all));
    s.chunks[id] = all.length;
    s.from = s.from ?? all[0].t;
    s.last = all.at(-1);
    added += fresh.length;
  }
  return added;
}

const isDue = (s, now) => !s?.caughtUp || now - s.last.t >= REFRESH_MS;

/** One run: at most PAGES_PER_RUN pages, one at a time. `ok` = nothing failed (a backfill still under way is ok). */
export async function runHlFunding(env, { lock, coins = OKX_OI_COINS, fetchImpl = (...a) => globalThis.fetch(...a), clock = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (typeof lock !== "function") throw new Error("runHlFunding needs the NexusLock lease");
  const kv = kvOf(env);
  return lock(LOCK_KEYS.hlFunding(), async () => {
    const now = clock(), state = await readState(kv);
    const due = coins.filter((c) => isDue(state.coins[c], now)).sort((a, b) => (state.coins[a]?.triedAt || 0) - (state.coins[b]?.triedAt || 0));
    if (!due.length) return { ok: true, skipped: "nothing due" };
    let pages = 0, added = 0, error = null;
    for (const coin of due) {
      if (pages >= PAGES_PER_RUN || error) break;
      const s = state.coins[coin] = { chunks: {}, from: null, last: null, caughtUp: false, ...state.coins[coin], triedAt: now, error: null };
      const got = [];
      let from = s.last ? s.last.t + 1 : now - BACKFILL_DAYS * DAY, done = false;
      try {
        while (!done && pages < PAGES_PER_RUN) {
          if (pages) await sleep(PAGE_GAP_MS);
          pages++;
          const r = await fetchImpl(HL_INFO_URL, { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: "fundingHistory", coin, startTime: from }), signal: AbortSignal.timeout(TIMEOUT_MS) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const page = await r.json(), rows = hlFundingRows(page, coin, clock());
          if (!rows) throw new Error("reply not in the shape we know");
          if (!rows.length && !got.length) throw new Error("no funding rows for this coin");
          if (rows.length && rows[0].t < from) throw new Error("page starts before the time asked");
          got.push(...rows);
          done = rows.length < PAGE_ROWS;
          if (!done) from = rows.at(-1).t + 1;
        }
      } catch (e) { error = s.error = String(e?.message || e).slice(0, 120); }
      try {
        added += await store(kv, coin, s, got);
        if (done) s.caughtUp = true;
      } catch (e) { error = s.error = String(e?.message || e).slice(0, 120); }
    }
    state.at = clock();
    await kv.put(HLFUND_STATE_KEY, JSON.stringify(state));
    return { ok: !error, pages, added, caughtUp: coins.filter((c) => state.coins[c]?.caughtUp).length, of: coins.length, error };
  });
}

/**
 * One coin's settled funding over [from, to], for a future read. Throws SeriesUnread on a chunk that is unreadable or
 * shorter than what was stored. A coin never recorded = [].
 */
export async function readHlFunding(kv, coin, { from = 0, to = Infinity } = {}) {
  const chunks = (await readState(kv)).coins[coin]?.chunks || {};
  const first = chunkOf(from), last = Number.isFinite(to) ? chunkOf(to) : "9999Q9";
  const ids = Object.keys(chunks).filter((id) => id >= first && id <= last).sort();
  const parts = await Promise.all(ids.map((id) => readChunk(kv, coin, id, chunks[id])));
  return parts.flat().filter((r) => r.t >= from && r.t <= to);
}

/** How far each coin's record goes, for the public route. */
export async function hlFundingStatus(kv, coins = OKX_OI_COINS) {
  const s = await readState(kv);
  return { at: s.at, caughtUp: coins.filter((c) => s.coins[c]?.caughtUp).length, of: coins.length,
    coins: Object.fromEntries(coins.map((c) => { const x = s.coins[c];
      return [c, x ? { from: x.from, to: x.last?.t ?? null, rows: Object.values(x.chunks).reduce((a, n) => a + n, 0), caughtUp: x.caughtUp, error: x.error } : null]; })) };
}
