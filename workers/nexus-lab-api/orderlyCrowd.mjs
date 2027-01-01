// orpos:* — who holds Orderly's open interest, recorded hourly (borst 2026-12-25).
// RECORDING ONLY. No strategy, bot, grader or archive job reads it (test-pinned): a rule on it is a new registration.
//
//   orpos:pos:{COIN}:{2026Q4}   [{ t, mark, long, short, nl, ns, l1, l3, s1, s3 }]   every open position, market makers included
//   orpos:tr:{COIN}:{2026Q4}    [{ t, long, short }]                                 Orderly's own count without its market makers
//   orpos:state:v1              per series and coin: what each chunk holds, the last row, errors. Written LAST.
//
// Why: on 2026-12-25 one wallet held 62% of every BTC long on Orderly. A jump in our recorded oi:hist can be one trader, and
// neither source keeps a past: a missed hour is gone.
//
// pos: long / short = dollars open on that side at the mark; nl / ns = wallets on it; l1 / l3, s1 / s3 = the share held by its
// biggest wallet / biggest three (0 to 1). One wallet = one address, its accounts at every builder added up. No address is kept.
// tr:  long / short in COINS, both positive.
//
// The two are separate series, each with its own `t` = when we had the answer. One failing never holds up or blanks the other,
// and nothing is filled in later: three runs an hour, the first good reading of each stays.
//
// Positions come from Orderly's Public Info API, whose request budget is its own: nothing live shares it.
import { orderlyGet } from "./orderlyGet.mjs";
import { ORDERLY_PUBLIC_QUERY } from "./routes-smart.mjs";
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { ARCHIVE_COINS, chunkOf } from "./histArchive.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";
import { perpOf } from "../../app/lib/recordedUniverse.mjs";

const H = 3600_000, DAY = 24 * H;
export const QUERY_URLS = Object.freeze(["https://api-evm.orderly.org/v1/public/query", ORDERLY_PUBLIC_QUERY]);
export const TRADERS_OI_URL = "https://api-evm.orderly.org/v1/public/market_info/traders_open_interests";
export const CROWD_COINS = ARCHIVE_COINS;                                // the coins every strategy trades or is checked on
export const CROWD_RUN_MINUTES = Object.freeze([2, 9, 39]);             // 9 and 39 only fill what the run before lacked
export const CROWD_STATE_KEY = "orpos:state:v1";
export const SERIES = Object.freeze(["pos", "tr"]);
export const crowdKey = (series, coin, chunk) => `orpos:${series}:${coin}:${chunk}`;
export const PAGE_ROWS = 5000, MAX_PAGES = 6;                           // Orderly's own page limit; ~4,000 positions at the start
export const MIN_READ = 0.98;                                           // positions open and close while we page
// The whole list took Orderly 2.5s and, an hour later, 15s (2026-12-25). READ_BUDGET_MS cuts a run off, retries and all, inside its lease.
export const TRIES = 4, TIMEOUT_MS = 40_000, READ_BUDGET_MS = 150_000, CROWD_LEASE_MS = 4 * 60_000;
export const STALE_MS = 2 * H;
export const DAYS_DEFAULT = 30, DAYS_MAX = 90;

const hourOf = (t) => Math.floor(t / H);
/** A venue's number, or NaN. null and "" are unread (Number() would make them 0), and NaN fails every comparison below (null >= 0 is true). */
const num = (v) => (v == null || v === "" ? NaN : Number(v));
const sane = (x) => x >= 0 && x < Infinity;
const kvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;
const why = (e) => String(e?.message || e).slice(0, 100);

/** One page. orderlyGet retries a 429, a dropped connection and Cloudflare's 403 challenge page, which Workers get here now and
 *  then (seen 2026-12-25). Two hostnames serve the same answer, so each try asks the other one. */
async function readPage(cursor, io, until) {
  const body = JSON.stringify({ type: "platformPositions", limit: PAGE_ROWS, ...(cursor ? { cursor } : {}) });
  let n = 0;
  const post = async (_url, init) => {
    const left = until - io.clock();
    if (left <= 0) throw new Error("out of time, left for the next run");
    return io.fetchImpl(QUERY_URLS[n++ % QUERY_URLS.length], { ...init, method: "POST", body,
      headers: { ...init.headers, "Content-Type": "application/json" }, signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, left)) });
  };
  const r = await orderlyGet(QUERY_URLS[0], { tries: TRIES, fetchImpl: post, sleep: io.sleep, random: io.random });
  if (r?.success !== true || !Array.isArray(r.data?.rows)) throw new Error("positions: reply not in the shape we know");
  return r.data;
}

/** Every open position, or it throws: a share worked out on part of the list is a wrong share. */
export async function readPositions(io) {
  const until = io.clock() + READ_BUDGET_MS, seen = new Map();
  let cursor = null, total = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const d = await readPage(cursor, io, until);
    total ??= num(d.total_positions);
    for (const r of d.rows) seen.set(`${r?.account_id}|${r?.symbol}|${r?.side}|${r?.margin_mode}`, r);
    cursor = d.next_cursor || null;
    if (!cursor) break;
  }
  if (cursor) throw new Error(`positions: more than ${MAX_PAGES} pages`);
  if (!(total > 0) || seen.size < total * MIN_READ) throw new Error(`positions: read ${seen.size} of ${total > 0 ? total : "an unknown number"}`);
  return { rows: [...seen.values()], t: io.clock() };
}

const share = (sorted, n, total) => Math.round((sorted.slice(0, n).reduce((a, b) => a + b, 0) / total) * 1e4) / 1e4;
const side = (wallets) => {
  const sorted = [...wallets.values()].sort((a, b) => b - a), total = sorted.reduce((a, b) => a + b, 0);
  // Nobody on a side is a real 0 dollars, but a share of nothing is not a number.
  return { usd: Math.round(total), n: sorted.length, top1: total > 0 ? share(sorted, 1, total) : null, top3: total > 0 ? share(sorted, 3, total) : null };
};

/** Positions → { rows: { COIN: row }, unlisted, bad }. One unusable position makes its whole coin `bad`: never a quiet undercount. */
export function crowdRows(positions, coins, t) {
  const at = new Map(coins.map((c) => [perpOf(c), { coin: c, mark: null, LONG: new Map(), SHORT: new Map(), n: 0, ok: true }]));
  for (const p of positions) {
    const m = at.get(p?.symbol);
    if (!m) continue;
    m.n++;
    const usd = num(p.notional), mark = num(p.mark_price), who = p.address || p.account_id, wallets = p.side === "LONG" || p.side === "SHORT" ? m[p.side] : null;
    if (!wallets || !who || !sane(usd) || !sane(mark) || mark === 0) { m.ok = false; continue; }
    m.mark ??= mark;
    if (usd > 0) wallets.set(who, (wallets.get(who) || 0) + usd);
  }
  const rows = {}, unlisted = [], bad = [];
  for (const m of at.values()) {
    if (!m.n) { unlisted.push(m.coin); continue; }
    if (!m.ok) { bad.push(m.coin); continue; }
    const l = side(m.LONG), s = side(m.SHORT);
    rows[m.coin] = { t, mark: m.mark, long: l.usd, short: s.usd, nl: l.n, ns: s.n, l1: l.top1, l3: l.top3, s1: s.top1, s3: s.top3 };
  }
  return { rows, unlisted, bad };
}

/** Orderly's market-maker-free open interest → the same shape. Its short side arrives negative. */
export function tradersRows(list, coins, t) {
  const at = new Map(list.map((r) => [r?.symbol, r])), rows = {}, unlisted = [], bad = [];
  for (const coin of coins) {
    const r = at.get(perpOf(coin));
    if (!r) { unlisted.push(coin); continue; }
    const long = num(r.long_oi), short = num(r.short_oi);
    if (!sane(long) || !sane(-short)) { bad.push(coin); continue; }
    rows[coin] = { t, long, short: Math.abs(short) };
  }
  return { rows, unlisted, bad };
}

const READERS = {
  pos: async (io, coins) => {
    const { rows, t } = await readPositions(io);
    // The whole list, for the one other thing that needs it (smartMakers.mjs). Its failure never costs this recording.
    try { await io.onPositions?.(rows, t); } catch (e) { console.error("[orpos] hand-over failed:", why(e)); }
    return crowdRows(rows, coins, t);
  },
  tr: async (io, coins) => {
    const body = await orderlyGet(TRADERS_OI_URL, { tries: TRIES, sleep: io.sleep, random: io.random, fetchImpl: (u, init) => io.fetchImpl(u, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }) });
    if (body?.success !== true || !body.data?.rows?.length) throw new Error("traders: reply not in the shape we know");
    return tradersRows(body.data.rows, coins, io.clock());
  },
};

/** One chunk, never shorter than what we know was stored: a short read would lose the rest at the next write. */
async function readChunk(kv, series, coin, id, atLeast) {
  const key = crowdKey(series, coin, id), rows = await readSeriesStrict(kv, key);
  if (rows.length < atLeast) throw new SeriesUnread(key, `holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

/** One series, this hour. Never throws: what went wrong is in s.error, and the hour isn't marked done. */
async function record(kv, series, s, coins, io) {
  let got;
  try { got = await READERS[series](io, coins); } catch (e) { s.error = why(e); return 0; }
  const errors = got.bad.length ? [`no usable numbers for ${got.bad.join(", ")}`] : [];
  if (!Object.keys(got.rows).length) errors.push("not one of our coins was in the reply");
  let added = 0, hour = null;
  await Promise.all(Object.entries(got.rows).map(async ([coin, row]) => {
    const had = s.coins[coin] || { chunks: {}, last: null }, id = chunkOf(row.t);
    hour = hourOf(row.t);
    try {
      const old = await readChunk(kv, series, coin, id, had.chunks[id] || 0);
      // The first reading in an hour stays: a second one would rewrite what was known at the time.
      const all = old.some((r) => hourOf(r.t) === hour) ? old : [...old, row];
      if (all !== old) { await kv.put(crowdKey(series, coin, id), JSON.stringify(all)); added++; }
      s.coins[coin] = { chunks: { ...had.chunks, [id]: all.length }, last: all.at(-1) };
    } catch (e) { errors.push(`${coin}: ${why(e)}`); }
  }));
  s.error = errors.length ? errors.slice(0, 5).join("; ") : null;
  s.unlisted = got.unlisted;
  if (!errors.length) s.doneHour = hour;
  return added;
}

const EMPTY = () => ({ at: null, ...Object.fromEntries(SERIES.map((k) => [k, { doneHour: null, error: null, unlisted: [], coins: {} }])) });
const readState = (kv) => readJsonStrict(kv, CROWD_STATE_KEY, { empty: EMPTY(), isShape: (v) => SERIES.every((k) => !!v?.[k]?.coins) });

/** One run. `ok` = this hour is recorded in BOTH series for every coin Orderly lists: the only case the job is stamped. */
export async function runOrderlyCrowd(env, { lock, coins = CROWD_COINS, fetchImpl = (...a) => globalThis.fetch(...a), clock = Date.now,
  onPositions = null, random = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (typeof lock !== "function") throw new Error("runOrderlyCrowd needs the NexusLock lease");
  const kv = kvOf(env), io = { fetchImpl, sleep, random, clock, onPositions };
  return lock(LOCK_KEYS.orderlyCrowd(), async () => {
    const hour = hourOf(clock()), state = await readState(kv);
    const due = SERIES.filter((k) => state[k].doneHour !== hour);
    if (!due.length) return { ok: true, skipped: "nothing due" };
    const added = {};
    await Promise.all(due.map(async (k) => { added[k] = await record(kv, k, state[k], coins, io); }));
    state.at = clock();
    await kv.put(CROWD_STATE_KEY, JSON.stringify(state));
    return { ok: SERIES.every((k) => state[k].doneHour === hour), added, errors: SERIES.map((k) => state[k].error).filter(Boolean) };
  });
}

/** One coin's rows over [from, to], known at `t`, nothing filled in. Throws SeriesUnread on an unreadable or short chunk. */
export async function readOrderlyCrowd(kv, series, coin, { from = 0, to = Infinity } = {}, state = null) {
  const chunks = (state || await readState(kv))[series].coins[coin]?.chunks || {};
  const last = Number.isFinite(to) ? chunkOf(to) : "9999Q9", first = chunkOf(from);
  const ids = Object.keys(chunks).filter((id) => id >= first && id <= last).sort();
  const parts = await Promise.all(ids.map((id) => readChunk(kv, series, coin, id, chunks[id])));
  return parts.flat().filter((r) => r.t >= from && r.t <= to);
}

const age = (last, now) => ({ at: last.t, ageMin: Math.max(0, Math.round((now - last.t) / 60_000)), stale: now - last.t > STALE_MS });
const posView = (r, now) => (r ? { ...age(r, now), mark: r.mark,
  long: { usd: r.long, wallets: r.nl, top1: r.l1, top3: r.l3 }, short: { usd: r.short, wallets: r.ns, top1: r.s1, top3: r.s3 } } : null);
const trView = (r, now) => (r ? { ...age(r, now), longCoins: r.long, shortCoins: r.short } : null);

const NOTE = "Recording only: no strategy reads it. positions = every open position on Orderly, market makers included; top1 / top3 = the share of that side held by "
  + "its biggest wallet / biggest three (0 to 1). traders = Orderly's own open interest without its market makers, in coins. stale = over 2 hours old.";

/** GET /intel/orderly-positioning (every coin's last reading) and /intel/orderly-positioning/:coin?days=30 (both series). */
export async function handleOrderlyCrowd(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "orderly-positioning" && parts.length <= 3 && request.method === "GET")) return null;
  const kv = kvOf(env);
  try {
    const state = await readState(kv);
    if (!parts[2]) {
      const coins = Object.fromEntries(CROWD_COINS.map((c) => [c, { positions: posView(state.pos.coins[c]?.last, now), traders: trView(state.tr.coins[c]?.last, now) }]));
      return json({ at: state.at, coins, errors: { positions: state.pos.error, traders: state.tr.error },
        unlisted: { positions: state.pos.unlisted, traders: state.tr.unlisted }, note: NOTE }, request);
    }
    const coin = String(parts[2]).toUpperCase();
    if (!CROWD_COINS.includes(coin)) return json({ error: "coin not recorded", coins: CROWD_COINS }, request, 404);
    const asked = Number(new URL(request.url).searchParams.get("days"));
    const days = asked >= 1 ? Math.min(Math.floor(asked), DAYS_MAX) : DAYS_DEFAULT, from = now - days * DAY;
    // Each series on its own: one that can't be read is null and named, the other is still served.
    const unread = [];
    const part = (name, k) => readOrderlyCrowd(kv, k, coin, { from }, state).catch((e) => { unread.push(name); console.error(`[orpos] ${name} ${coin}:`, why(e)); return null; });
    const [positions, traders] = await Promise.all([part("positions", "pos"), part("traders", "tr")]);
    return json({ coin, days, positions, traders, unread, note: `${NOTE} Rows: nl / ns = wallets, l1 / l3 and s1 / s3 = top1 / top3 of the longs and the shorts.` }, request, unread.length === 2 ? 503 : 200);
  } catch (e) { console.error("[orpos] read failed:", why(e)); return json({ error: "unread" }, request, 503); }
}
