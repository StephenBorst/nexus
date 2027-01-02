// okxliq:* — every forced close OKX publishes, added up by the hour (borst 2027-01-01).
// RECORDING ONLY. No strategy, bot, grader, archive job or screen reads it (test-pinned): a rule on it is a new registration.
//
//   okxliq:{COIN}:{2027Q1}   [{ t, long, short, longUsd, shortUsd, nLong, nShort }]   the coin's USDT perp
//   okxliq:state:v1          per coin: where it starts, what each chunk holds, hours half counted, what is owed or lost, errors. Written LAST.
//
// long = longs forced to sell, short = shorts forced to buy: coins, dollars at OKX's own bkPx, number of orders. t = the hour's
// OPEN: the value is known at t + 1h, and a future read must stamp its event there. An hour with no order is a real 0.
// `late: true` = recorded more than 2h after the hour closed (okxOi.mjs explains the rule). It starts at its first run: no backfill.
//
// Why: liq:hist (liquidations.mjs) asks for OKX's newest 100 orders once an hour and keeps what it gets. 36% of BTC's recorded
// hours hit that 100. It stays exactly as it is: liquidation_flush_absorb trades on it and keeps its record.
//
// A PAGE IS NOT THE NEWEST 100 (measured 2027-01-01; the same question always gets the same answer): it behaves as if orders sat
// in buckets and only the newest one or two of each were shown, so a trader closed in thirty slices shows as two and the page
// reaches further back instead. Paging by 100 saw 60% of the dollars in BTC's 16:00 hour on 2026-12-31, and 74 of 208 orders in a
// ZEC burst. The newest order under the time you ask from is always there, so we count that one (and any in its millisecond) and
// ask again from just under it: about one call an order. Checked on three bursts, 452 orders: 1,428 other questions about the same
// minutes showed none this walk lacked. Never "optimize" it back into pages.
//
// Also OKX's side:
//   · `after` = orders EARLIER than it (exclusive). It keeps the last 24 hours and no more: an hour missed for a day is gone for good.
//   · It took this endpoint out of its docs in 2023 and it still answers. It may stop without notice: hence the owner alert.
//   · Its docs say of the same feed on the socket that it "doesn't represent the total number of liquidations on OKX".
//
// A cascade can't run away with a run: calls, time, pace and refusals are all capped, and an hour too big for one run is NOT
// stored half counted. Its running total and the place it got to wait in the state, and the next run carries on from there.
import { okxGetAll } from "./okx.mjs";
import { isLate } from "./okxOi.mjs";
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { ARCHIVE_COINS, chunkOf } from "./histArchive.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";

const MIN = 60_000, H = 60 * MIN, DAY = 24 * H;
const PUBLIC = "https://www.okx.com/api/v5/public";
export const LIQ_COINS = ARCHIVE_COINS;             // the 19 coins every strategy trades or is checked on
export const LIQ_RUN_MINUTES = Object.freeze([31, 36, 42]); // past SETTLE_MS and clear of OKX's other runs; 36 and 42 only finish what is owed
export const LIQ_STATE_KEY = "okxliq:state:v1";
export const liqKey = (coin, chunk) => `okxliq:${coin}:${chunk}`;
const PAGE = 100;                                   // the most OKX gives. Fewer than ~65 and it shows only ONE order a bucket.
export const DEPTH_H = 22;                          // whole hours that are always inside OKX's 24
export const MAX_CALLS = 600;                       // a run, retries included. A still hour takes ~50, a busy one ~500, a cascade several runs.
export const BUDGET_MS = 90_000;
export const GAP_MS = 100;                          // between any two calls: 20 in 2 seconds. 60 at once were not refused.
const LANES = 3;                                    // coins asked at the same time, never one coin twice
export const STOP_AFTER_REFUSED = 3;                // refusals in a row (3 tries each, backing off) = the run stops
const SETTLE_MS = 20 * MIN;                         // an hour is taken no sooner than this after it closes
const BEHIND_H = 3;
export const DAYS_DEFAULT = 30, DAYS_MAX = 90;

const hourOf = (t) => Math.floor(t / H) * H;
/** The newest hour we take (its OPEN time). */
export const newestTaken = (now) => hourOf(now - SETTLE_MS) - H;
const kvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;
const why = (e) => String(e?.message || e).slice(0, 120);
const readState = (kv) => readJsonStrict(kv, LIQ_STATE_KEY, { empty: { at: null, coins: {} }, isShape: (v) => !!v?.coins && typeof v.coins === "object" });
const instOf = (coin) => `${coin}-USDT-SWAP`;
const pageUrl = (coin, after) => `${PUBLIC}/liquidation-orders?instType=SWAP&uly=${coin}-USDT&state=filled&limit=${PAGE}&after=${after}`;
/** Half-counted hours are kept in contracts: what a contract is worth is applied once, when the hour is stored. */
const blank = () => ({ long: 0, short: 0, longPx: 0, shortPx: 0, nLong: 0, nShort: 0 });

/** OKX's reply → its orders, newest first, or null when any of it can't be read: an order left out would be a wrong total. */
export function liqOrders(data, coin, after) {
  if (!Array.isArray(data)) return null;
  const out = [];
  for (const g of data) {
    if (g?.instId !== instOf(coin) || !Array.isArray(g.details)) return null;
    for (const d of g.details) {
      const ts = Number(d?.ts), sz = Number(d?.sz), px = Number(d?.bkPx), side = d?.posSide;
      if (!(ts > 0 && ts < after) || !(sz > 0 && sz < Infinity) || !(px > 0 && px < Infinity) || (side !== "long" && side !== "short")) return null;
      if (out.length && ts > out.at(-1).ts) return null; // not newest first: paging by time would skip some
      out.push({ ts, sz, px, side });
    }
  }
  return out;
}

/** What one contract is, in coins, per coin. A coin OKX doesn't list live is left out. */
export function contractSizes(data) {
  const out = {};
  for (const r of Array.isArray(data) ? data : []) {
    const size = Number(r?.ctVal) * Number(r?.ctMult || 1), m = /^([A-Z0-9]+)-USDT-SWAP$/.exec(r?.instId || "");
    if (m && r.ctType === "linear" && r.ctValCcy === m[1] && size > 0 && size < Infinity) out[m[1]] = size;
  }
  return out;
}

function add(sum, o) {
  sum[o.side] += o.sz;
  sum[`${o.side}Px`] += o.sz * o.px;
  sum[o.side === "long" ? "nLong" : "nShort"]++;
}
const coinsOf = (contracts, size) => Number((contracts * size).toPrecision(9));
const toRow = (t, p, size) => ({ t, long: coinsOf(p.long, size), short: coinsOf(p.short, size), longUsd: Math.round(p.longPx * size), shortUsd: Math.round(p.shortPx * size), nLong: p.nLong, nShort: p.nShort });

/** One chunk, never shorter than what we know was stored: a short read would lose the rest at the next write. */
async function readChunk(kv, key, atLeast) {
  const rows = await readSeriesStrict(kv, key);
  if (rows.length < atLeast) throw new SeriesUnread(key, `holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

/** Hours we owe and OKX still serves whole, newest first. */
function owed(s, now) {
  const top = newestTaken(now), out = [];
  for (let t = top; t >= s.start && t > top - DEPTH_H * H; t -= H) if (!s.rows.has(t)) out.push(t);
  return out;
}

async function load(kv, coin, was = {}, size, now) {
  const top = newestTaken(now), start = was.start ?? top, chunks = { ...was.chunks }, rows = new Map();
  for (const id of new Set([chunkOf(top - (DEPTH_H - 1) * H), chunkOf(top)])) {
    const got = await readChunk(kv, liqKey(coin, id), chunks[id] || 0);
    for (const r of got) rows.set(r.t, r);
    if (got.length) chunks[id] = got.length;
  }
  const s = { coin, size, start, rows, chunks, half: {}, touched: new Set(), added: 0, quiet: false, error: null };
  for (const t of owed(s, now)) if (was.half?.[t]) s.half[t] = { ...was.half[t] };
  return s;
}

/**
 * One coin, one call: the newest order not counted yet, in the newest hour we owe. Mutates `s`; returns what it did and the
 * calls it took. `at` = everything from there up is counted. Only the top of the answer is used (see "A page is not").
 */
async function step(s, now, get, since) {
  const want = owed(s, now), after = s.half[want[0]]?.at ?? want[0] + H;
  const r = await okxGetAll([pageUrl(s.coin, after)], get), did = (what, error = null) => { s.error = error; return { what, calls: r.attempts }; };
  if (!r.ok) return did("refused", `${r.reason}, ${r.attempts} tries`);
  const got = liqOrders(r.json[0].data, s.coin, after);
  if (!got) return did("stuck", "an answer we couldn't read");
  // No order at all in 24 hours: a very quiet coin, or an empty answer. Nobody can tell, so no 0 is stored for it.
  if (!got.length) { s.quiet = true; return did("stuck"); }
  const ts = got[0].ts, tied = got.filter((o) => o.ts === ts), last = tied.length === got.length; // nothing older at all
  for (const t of want) {
    if (t + H <= ts) break;
    const p = s.half[t] || { at: t + H, ...blank() };
    if (hourOf(ts) === t && ts < p.at) for (const o of tied) add(p, o); // an hour an earlier run got further into keeps its own count
    p.at = last ? t : Math.max(t, Math.min(p.at, ts));
    s.half[t] = p;
  }
  for (const t of want) {
    const p = last ? (s.half[t] ||= { at: t, ...blank() }) : s.half[t];
    if (!p || p.at > t) continue;
    const row = toRow(t, p, s.size);
    s.rows.set(t, isLate(t, now, since) ? { ...row, late: true } : row);
    s.touched.add(chunkOf(t)); s.added++; delete s.half[t];
  }
  return did(owed(s, now).length ? "more" : "done");
}

/** Writes the chunks this run added to, and returns the coin's line in the state. */
async function save(kv, s, now) {
  const all = [...s.rows.values()].sort((a, b) => a.t - b.t);
  for (const id of s.touched) {
    const rows = all.filter((r) => chunkOf(r.t) === id);
    await kv.put(liqKey(s.coin, id), JSON.stringify(rows));
    s.chunks[id] = rows.length;
  }
  const due = (newestTaken(now) - s.start) / H + 1, held = Object.values(s.chunks).reduce((a, n) => a + n, 0), owing = owed(s, now), still = owing.length;
  return { start: s.start, to: all.at(-1)?.t ?? null, upTo: newestTaken(now), owing, chunks: s.chunks, owed: still, lost: Math.max(0, due - held - still), late: all.filter((r) => r.late).length,
    quiet: s.quiet, half: s.half, error: s.error };
}

/**
 * One run. The coins take turns, a call each, so one coin's cascade never starves the rest; the order starts one coin later
 * each hour. `ok` = every coin is up to date, or had no order all day.
 */
export async function runOkxLiq(env, { now = Date.now(), lock, coins = LIQ_COINS, fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = Date.now, random = Math.random } = {}) {
  if (typeof lock !== "function") throw new Error("runOkxLiq needs the NexusLock lease");
  const kv = kvOf(env);
  return lock(LOCK_KEYS.okxLiq(), async () => {
    const prev = await readState(kv), top = newestTaken(now);
    if (coins.every((c) => prev.coins[c] && !prev.coins[c].owed && !prev.coins[c].error && prev.coins[c].to === top)) return { skipped: "nothing owed", ok: true };
    const deadline = clock() + BUDGET_MS, since = Number.isFinite(prev.lateSince) ? prev.lateSince : now;
    const get = { tries: 3, fetchImpl, sleep, random, deadline, now: clock };
    const state = { at: now, lateSince: since, coins: { ...prev.coins } };
    const fail = (coin, e) => { state.coins[coin] = { ...prev.coins[coin], error: why(e) }; console.error("[okx-liq]", coin, why(e)); };
    const inst = await okxGetAll([`${PUBLIC}/instruments?instType=SWAP`], get);
    const sizes = inst.ok ? contractSizes(inst.json[0].data) : {};
    const open = [];
    await Promise.all(coins.map(async (coin, i) => {
      // Without the contract's size there is no total to store. The next run finds the hour still there.
      if (!sizes[coin]) { fail(coin, inst.ok ? "no live USDT perp on OKX" : `contract sizes: ${inst.reason}`); return; }
      try { open[i] = await load(kv, coin, prev.coins[coin], sizes[coin], now); } catch (e) { fail(coin, e); } // never rebuilt from a misread
    }));
    const k = Math.floor(now / H) % Math.max(1, coins.length);
    const todo = [...open.slice(k), ...open.slice(0, k)].filter((s) => s && owed(s, now).length);
    let calls = inst.attempts, refused = 0, slot = 0;
    const going = () => todo.length && calls + 3 * LANES <= MAX_CALLS && refused < STOP_AFTER_REFUSED && clock() < deadline;
    await Promise.all(Array.from({ length: LANES }, async () => {
      while (going()) {
        const s = todo.shift(), t = clock(), at = Math.max(t, slot);
        slot = at + GAP_MS;
        await sleep(at - t);
        const d = await step(s, now, get, since);
        calls += d.calls;
        refused = d.what === "refused" ? refused + 1 : 0;
        if (d.what === "more") todo.push(s); // a coin refused or stuck waits for the next run
      }
    }));
    let added = 0;
    for (const s of open.filter(Boolean)) {
      try { state.coins[s.coin] = await save(kv, s, now); added += s.added; } catch (e) { fail(s.coin, e); }
    }
    await kv.put(LIQ_STATE_KEY, JSON.stringify(state));
    const quiet = coins.filter((c) => state.coins[c]?.quiet && !state.coins[c].error);
    const behind = coins.filter((c) => !(state.coins[c]?.to >= top - BEHIND_H * H) && !quiet.includes(c));
    return { ok: behind.length === 0 && quiet.length < coins.length, calls, added, behind, quiet, stopped: refused >= STOP_AFTER_REFUSED,
      unfinished: coins.flatMap((c) => Object.keys(state.coins[c]?.half || {}).map((t) => `${c}:${new Date(Number(t)).toISOString().slice(0, 13)}`)) };
  });
}

/**
 * What the owner alerts need (app/lib/opsDigest.mjs liqStep): { COIN: { lost, oldest } } as of NOW, not as of the coin's last good
 * run, so a coin the recorder can't even open is still counted. lost = hours gone for good, a running total; oldest = the open of
 * the oldest hour still missing that OKX can still serve, or null (also for a coin with no order all day: its next order fills
 * those hours as real zeros, nothing is failing). Counts hours only, never a value. Throws when the state is unread.
 */
export async function liqGaps(env, now = Date.now()) {
  const top = newestTaken(now), out = {};
  for (const [coin, x] of Object.entries((await readState(kvOf(env))).coins)) {
    if (!(x?.start > 0)) continue; // never ran: nothing to have lost
    // A line from before `owing` was kept names its missing hours only when there were none.
    const known = Array.isArray(x.owing), upTo = known ? x.upTo : x.owed === 0 ? x.to : null;
    if (upTo == null) { out[coin] = { lost: x.lost ?? 0, oldest: null }; continue; }
    const missing = known ? [...x.owing] : [];
    for (let t = upTo + H; t <= top; t += H) missing.push(t);
    const open = missing.filter((t) => t > top - DEPTH_H * H);
    out[coin] = { lost: (x.lost ?? 0) + missing.length - open.length, oldest: open.length && !(x.quiet && !x.error) ? Math.min(...open) : null };
  }
  return out;
}

/** One coin over [from, to], for a future read. Throws on a chunk that is unreadable or shorter than what was stored. */
export async function readOkxLiq(kv, coin, { from = 0, to = Infinity } = {}) {
  const chunks = (await readState(kv)).coins[coin]?.chunks || {};
  const first = chunkOf(from), last = Number.isFinite(to) ? chunkOf(to) : "9999Q9";
  const ids = Object.keys(chunks).filter((id) => id >= first && id <= last).sort();
  return (await Promise.all(ids.map((id) => readChunk(kv, liqKey(coin, id), chunks[id])))).flat().filter((r) => r.t >= from && r.t <= to);
}

const NOTE = "Forced closes OKX publishes on the coin's USDT perp, added up by the hour: long = longs forced to sell, short = shorts forced to buy, in coins, dollars and orders. OKX says its feed doesn't carry every liquidation. Recording only: no strategy reads it. t = the hour's open; its value is known at t + 1h. late = recorded more than 2h after the hour closed.";

/** GET /intel/okx-liq (how complete each coin is) and /intel/okx-liq/:coin?days=30 (the rows). Read-only, public market data. */
export async function handleOkxLiq(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "okx-liq" && parts.length <= 3 && request.method === "GET")) return null;
  const kv = kvOf(env), coin = String(parts[2] || "").toUpperCase();
  if (coin && !LIQ_COINS.includes(coin)) return json({ error: "coin not recorded", coins: LIQ_COINS }, request, 404);
  try {
    if (coin) {
      const days = Math.min(DAYS_MAX, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || DAYS_DEFAULT));
      return json({ coin, days, rows: await readOkxLiq(kv, coin, { from: now - days * DAY }), note: NOTE }, request);
    }
    const s = await readState(kv), view = (x) => (x ? { rows: Object.values(x.chunks || {}).reduce((a, n) => a + n, 0), from: x.start ?? null, to: x.to ?? null, owed: x.owed ?? null,
      lost: x.lost ?? null, unfinished: Object.keys(x.half || {}).length, late: x.late ?? null, quiet: x.quiet ?? null, error: x.error ?? null } : null);
    return json({ at: s.at, lateSince: s.lateSince ?? null, coins: Object.fromEntries(LIQ_COINS.map((c) => [c, view(s.coins[c])])), note: NOTE }, request);
  } catch (e) { console.error("[okx-liq] read failed:", why(e)); return json({ error: "unread" }, request, 503); }
}
