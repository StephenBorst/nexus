// gpos:* — global positioning: what the big outside venues hold, recorded hourly (borst 2026-12-24).
// RECORDING ONLY. No registered read, bot, grader or archive job reads it (test-pinned). Our recorded oi:hist is Orderly's own
// open interest and never moves to this series: a strategy on it is a new registration.
//
//   gpos:hl:{COIN}:{2026Q4}     [{ t, oi, mark, funding, premium, vol }]   Hyperliquid, one row an hour, never trimmed
//   gpos:okxfund:{COIN}         [{ t, rate }]                              OKX's settled funding, refilled from its ~92 days
//   gpos:hlfund:{COIN}:{2026Q4} [{ t, rate, premium }]                     Hyperliquid's settled funding (hlFundingHistory.mjs)
//   gpos:state:v1               the last good reading per coin, what each chunk holds, errors. Written LAST.
//
// Hyperliquid: ONE keyless call (metaAndAssetCtxs) holds every coin. `t` = when we had the answer, never the top of the
// hour, so a row can't be used before anyone could know it. oi is in COINS (dollars rise with the price; dollars = oi ×
// mark), funding is the rate per HOUR now being charged, premium a fraction, vol the last 24 hours in dollars. Hyperliquid
// serves no past open interest, so a missed hour is gone: three runs an hour, the first good one wins. A failed read
// stores NO row: the last reading is served with its age, never written again as if it were new.
//
// OKX is not poured into the Hyperliquid series when that fails: two venues' open interest are different numbers, and a
// jump from one to the other would look like a flush. Each venue keeps its own series, side by side. OKX's hourly open
// interest (60 days back) is already recorded by okxOi.mjs; this file only reads it, and adds OKX's settled funding.
//
// Chunks (a quarter each) keep the hourly parse the same size for good, however long the record gets.
import { okxGetAll, okxBackoffMs } from "./okx.mjs";
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { chunkOf } from "./histArchive.mjs";
import { OKX_OI_COINS, okxOiKey } from "./okxOi.mjs";
import { HL_INFO_URL, readHlFunding, hlFundingStatus } from "./hlFundingHistory.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";
import { annualize } from "../../app/lib/crossFunding.mjs";

const H = 3600_000, DAY = 24 * H;
export { HL_INFO_URL };
export const OKX_FUNDING_URL = "https://www.okx.com/api/v5/public/funding-rate-history";
export const GPOS_COINS = OKX_OI_COINS;                                  // the 19 coins we already record elsewhere
export const OKX_FUNDING_COINS = Object.freeze(["BTC", "ETH", "SOL"]);
export const GPOS_RUN_MINUTES = Object.freeze([3, 7, 37]);               // 7 and 37 only fill what the run before lacked
export const GPOS_STATE_KEY = "gpos:state:v1";
export const hlKey = (coin, chunk) => `gpos:hl:${coin}:${chunk}`;
export const okxFundKey = (coin) => `gpos:okxfund:${coin}`;
export const TIMEOUT_MS = 8_000;
export const HL_TRIES = 3;
export const STALE_MS = 2 * H;
export const DAYS_DEFAULT = 30, DAYS_MAX = 90;
const OKX_BUDGET_MS = 60_000, OKX_GAP_MS = 300, OKX_LAG_MS = 2 * 60_000;

const hourOf = (t) => Math.floor(t / H);
/** A venue's number, or null. null and "" are unread (Number() would make them 0). */
const num = (v) => { if (v == null || v === "") return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
const kvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;

/**
 * Hyperliquid's reply → { rows: { COIN: row }, unlisted, bad }, or null when it isn't one we can trust. Names and numbers
 * are two lists matched by position, so lists of different length are refused whole: one shift would give BTC's numbers
 * to ETH. A coin without open interest, mark or funding is `bad`; a missing premium or volume is null, never 0.
 */
export function hlRows(reply, coins, t) {
  const uni = reply?.[0]?.universe, ctx = reply?.[1];
  if (!Array.isArray(uni) || !Array.isArray(ctx) || !uni.length || uni.length !== ctx.length) return null;
  const at = new Map(uni.map((u, i) => [u?.isDelisted ? null : u?.name, i]));
  const rows = {}, unlisted = [], bad = [];
  for (const coin of coins) {
    if (!at.has(coin)) { unlisted.push(coin); continue; }
    const c = ctx[at.get(coin)], oi = num(c?.openInterest), mark = num(c?.markPx), funding = num(c?.funding);
    if (!(oi > 0) || !(mark > 0) || funding == null) { bad.push(coin); continue; }
    rows[coin] = { t, oi, mark, funding, premium: num(c.premium), vol: num(c.dayNtlVlm) };
  }
  return { rows, unlisted, bad };
}

/** One call for every coin, each try cut off at TIMEOUT_MS. Never throws: { reply, t } or { error }. */
async function readHl({ fetchImpl, sleep, random, clock }) {
  let error = "not asked";
  for (let i = 0; i < HL_TRIES; i++) {
    let retryAfter = null;
    try {
      const r = await fetchImpl(HL_INFO_URL, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs" }), signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.ok) return { reply: await r.json(), t: clock() };
      error = `HTTP ${r.status}`;
      retryAfter = r.headers?.get?.("retry-after");
      if (r.status !== 429 && r.status < 500) break; // a refusal, not a hiccup
    } catch (e) { error = String(e?.message || e).slice(0, 80); }
    if (i < HL_TRIES - 1) await sleep(okxBackoffMs(i, retryAfter, random));
  }
  return { error };
}

/** One chunk, never shorter than what we know was stored: a short read would lose the rest at the next write. */
async function readChunk(kv, coin, id, atLeast) {
  const rows = await readSeriesStrict(kv, hlKey(coin, id));
  if (rows.length < atLeast) throw new SeriesUnread(hlKey(coin, id), `holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

async function recordHl(kv, s, coins, io) {
  const got = await readHl(io);
  const parsed = got.error ? null : hlRows(got.reply, coins, got.t);
  if (!parsed) { s.error = got.error || "reply not in the shape we know"; return 0; }
  const { rows, unlisted, bad } = parsed, id = chunkOf(got.t), hour = hourOf(got.t), errors = [];
  let added = 0;
  await Promise.all(Object.entries(rows).map(async ([coin, row]) => {
    const had = s.coins[coin] || { chunks: {}, last: null };
    try {
      const old = await readChunk(kv, coin, id, had.chunks[id] || 0);
      // The first reading in an hour stays: a second one would rewrite what was known at the time.
      const all = old.some((r) => hourOf(r.t) === hour) ? old : [...old, row];
      if (all !== old) { await kv.put(hlKey(coin, id), JSON.stringify(all)); added++; }
      s.coins[coin] = { chunks: { ...had.chunks, [id]: all.length }, last: all.at(-1) };
    } catch (e) { errors.push(`${coin}: ${String(e?.message || e).slice(0, 80)}`); }
  }));
  if (bad.length) errors.push(`no usable numbers for ${bad.join(", ")}`);
  s.error = errors.length ? errors.slice(0, 5).join("; ") : null;
  s.unlisted = unlisted;
  if (!errors.length) s.doneHour = hour;
  return added;
}

/** OKX's reply → [{ t, rate }] ascending: the rate that was paid at `t`. */
export function okxFundingRows(data, now) {
  const out = new Map();
  for (const r of Array.isArray(data) ? data : []) {
    const t = num(r?.fundingTime), rate = num(r?.realizedRate) ?? num(r?.fundingRate);
    if (t > 0 && t <= now && rate != null) out.set(t, { t, rate });
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** When the next settlement should be readable: one more of the coin's own last interval. */
const fundingDue = (last) => (last?.t && last.everyMs ? last.t + last.everyMs + OKX_LAG_MS : 0);

/** Settled funding, asked only when a new one is due. One page holds ~92 days, so it backfills and heals itself. */
async function recordOkxFunding(kv, state, now, io) {
  let added = 0;
  const wrapped = (url) => io.fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  for (const coin of OKX_FUNDING_COINS) {
    const was = state[coin] || {};
    if (now < fundingDue(was.last)) continue;
    try {
      const r = await okxGetAll([`${OKX_FUNDING_URL}?instId=${coin}-USDT-SWAP&limit=400`],
        { tries: 3, fetchImpl: wrapped, sleep: io.sleep, random: io.random, deadline: now + OKX_BUDGET_MS, now: io.clock });
      if (!r.ok) throw new Error(r.reason);
      const old = await readSeriesStrict(kv, okxFundKey(coin));
      if (old.length < (was.n || 0)) throw new Error(`holds ${old.length} rows, ${was.n} were stored`);
      const have = new Set(old.map((x) => x.t));
      const fresh = okxFundingRows(r.json[0].data, now).filter((x) => !have.has(x.t)); // a stored one is never rewritten
      const rows = fresh.length ? [...old, ...fresh].sort((a, b) => a.t - b.t) : old;
      if (fresh.length) await kv.put(okxFundKey(coin), JSON.stringify(rows));
      added += fresh.length;
      const last = rows.at(-1), prev = rows.at(-2);
      state[coin] = { n: rows.length, from: rows[0]?.t ?? null, last: last ? { ...last, everyMs: prev ? last.t - prev.t : null } : null, error: null };
    } catch (e) { state[coin] = { ...was, error: String(e?.message || e).slice(0, 120) }; }
    await io.sleep(OKX_GAP_MS);
  }
  return added;
}

const EMPTY = () => ({ at: null, hl: { doneHour: null, error: null, unlisted: [], coins: {} }, okxFunding: {} });
const readState = (kv) => readJsonStrict(kv, GPOS_STATE_KEY, { empty: EMPTY(), isShape: (v) => !!v?.hl?.coins && !!v?.okxFunding });

/** One run. `ok` = this hour is recorded for every coin Hyperliquid lists: the only case the job is stamped. */
export async function runGlobalPositioning(env, { lock, coins = GPOS_COINS, fetchImpl = (...a) => globalThis.fetch(...a), clock = Date.now,
  random = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (typeof lock !== "function") throw new Error("runGlobalPositioning needs the NexusLock lease");
  const kv = kvOf(env), io = { fetchImpl, sleep, random, clock };
  return lock(LOCK_KEYS.globalPositioning(), async () => {
    const now = clock(), state = await readState(kv);
    const hlDue = state.hl.doneHour !== hourOf(now);
    const okxDue = OKX_FUNDING_COINS.some((c) => now >= fundingDue(state.okxFunding[c]?.last));
    if (!hlDue && !okxDue) return { ok: true, skipped: "nothing due" };
    const added = hlDue ? await recordHl(kv, state.hl, coins, io) : 0;
    const funding = okxDue ? await recordOkxFunding(kv, state.okxFunding, now, io) : 0;
    state.at = clock();
    await kv.put(GPOS_STATE_KEY, JSON.stringify(state));
    return { ok: state.hl.doneHour === hourOf(now), added, funding, error: state.hl.error,
      okxErrors: Object.entries(state.okxFunding).filter(([, v]) => v.error).map(([c, v]) => `${c}: ${v.error}`) };
  });
}

/**
 * Hyperliquid's rows for one coin over [from, to], for a future read: known at `t`, nothing filled in. Throws SeriesUnread
 * on a chunk that is unreadable or shorter than what was stored. A coin never recorded = [].
 */
export async function readHlPositioning(kv, coin, { from = 0, to = Infinity } = {}, state = null) {
  const chunks = (state || await readState(kv)).hl.coins[coin]?.chunks || {};
  const last = Number.isFinite(to) ? chunkOf(to) : "9999Q9", first = chunkOf(from);
  const ids = Object.keys(chunks).filter((id) => id >= first && id <= last).sort();
  const parts = await Promise.all(ids.map((id) => readChunk(kv, coin, id, chunks[id])));
  return parts.flat().filter((r) => r.t >= from && r.t <= to);
}

const reading = (last, now) => (last ? {
  at: last.t, ageMin: Math.max(0, Math.round((now - last.t) / 60_000)), stale: now - last.t > STALE_MS,
  oiCoins: last.oi, oiUsd: Math.round(last.oi * last.mark), mark: last.mark, fundingHourly: last.funding,
  fundingAnnualPct: annualize(last.funding, 1), premium: last.premium, volume24hUsd: last.vol,
} : null);
const settled = (last) => (last ? { at: last.t, rate: last.rate, everyH: last.everyMs ? last.everyMs / H : null,
  annualPct: last.everyMs ? annualize(last.rate, last.everyMs / H) : null } : null);

const NOTE = "Recording only: no strategy reads it. Hyperliquid = the last good reading, with its age; stale = over 2 hours old. "
  + "Open interest is in coins; fundingHourly is the rate per hour. OKX is its own series beside it, never a stand-in for Hyperliquid.";

/** GET /intel/global-positioning (every coin's last reading) and /intel/global-positioning/:coin?days=30 (the series). */
export async function handleGlobalPositioning(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "global-positioning" && parts.length <= 3 && request.method === "GET")) return null;
  const kv = kvOf(env);
  try {
    if (!parts[2]) {
      const s = await readState(kv);
      const coins = Object.fromEntries(GPOS_COINS.map((c) => [c, { hyperliquid: reading(s.hl.coins[c]?.last, now), okxFunding: settled(s.okxFunding[c]?.last) }]));
      // How far the funding history goes; unread = null, and the readings are still served.
      const hlFundingHistory = await hlFundingStatus(kv).catch((e) => { console.error("[gpos] funding status:", String(e?.message || e)); return null; });
      return json({ at: s.at, coins, error: s.hl.error, unlisted: s.hl.unlisted, hlFundingHistory, note: NOTE }, request);
    }
    const coin = String(parts[2]).toUpperCase();
    if (!GPOS_COINS.includes(coin)) return json({ error: "coin not recorded", coins: GPOS_COINS }, request, 404);
    const asked = Number(new URL(request.url).searchParams.get("days"));
    const days = asked >= 1 ? Math.min(Math.floor(asked), DAYS_MAX) : DAYS_DEFAULT, from = now - days * DAY;
    // Each series on its own: one that can't be read is null and named, the others are still served.
    const unread = [];
    const part = (name, p) => p.catch((e) => { unread.push(name); console.error(`[gpos] ${name} ${coin}:`, String(e?.message || e)); return null; });
    const since = (key) => readSeriesStrict(kv, key).then((rows) => rows.filter((r) => r.t >= from));
    const [hyperliquid, hlFunding, okxOi, okxFunding] = await Promise.all([
      part("hyperliquid", readHlPositioning(kv, coin, { from })),
      part("hlFunding", readHlFunding(kv, coin, { from })),
      part("okxOi", since(okxOiKey(coin))),
      part("okxFunding", OKX_FUNDING_COINS.includes(coin) ? since(okxFundKey(coin)) : Promise.resolve([])),
    ]);
    return json({ coin, days, hyperliquid, hlFunding, okxOi, okxFunding, unread, note: `${NOTE} hlFunding: the rate paid each hour. okxOi: t = the bar's open, known at t + 1h.` }, request, unread.length === 4 ? 503 : 200);
  } catch (e) { console.error("[gpos] read failed:", String(e?.message || e)); return json({ error: "unread" }, request, 503); }
}
