// okxtaker:* — OKX's own hourly taker flow, perp and spot (borst 2027-01-01).
// RECORDING ONLY. No strategy, bot, grader, archive job or screen reads it (test-pinned): a rule on it is a new registration.
//
//   okxtaker:perp:{COIN}:{2027Q1}   [{ t, buy, sell }]   the coin's USDT perp
//   okxtaker:spot:{COIN}:{2027Q1}   [{ t, buy, sell }]   every OKX spot pair of the coin added up (USDT, USDC, EUR…), OKX's own sum
//   okxtaker:state:v1               per series and coin: what each chunk holds, what is missing, errors. Written LAST.
//
// buy / sell = coins taken at market on that side over the whole hour. t = the bar's OPEN: the value is known at t + 1h, and a
// future read must stamp its event there. `late: true` = recorded more than 2h after the bar closed, so nobody had it in time
// (okxOi.mjs explains the rule); the first backfill carries no mark.
//
// Why: cvd:hist and spotcvd:hist are the last 100 trades at one moment of the hour, often seconds of a busy market. Against
// this series their direction agreed 51-52% of the time (60 days, 2027-01-01). Both stay exactly as they are: the strategies on them keep their record.
//
// A closed hour isn't settled at once (all 38 series watched over the 04:00 close, 2027-01-01): perp matched OKX's own candles after 3
// minutes, but spot answers moved for 11 minutes, up to 45% on one side, and now and then a server sent a finished hour with one side
// as 0. After that nothing moved, and none of 15,542 older hours had a 0. Hence SETTLE_MS, and a 0 is never stored.
//
// OKX keeps 1,440 hours of perp and 720 of spot, and the oldest leaves every hour. So each run asks for the newest hour it is
// MISSING: a refused hour, an outage and the first backfill are one step. A stored hour is never rewritten, nothing is trimmed.
import { okxGetAll } from "./okx.mjs";
import { newestClosed, isLate } from "./okxOi.mjs";
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { ARCHIVE_COINS, chunkOf } from "./histArchive.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";

const H = 3600_000, DAY = 24 * H;
const RUBIK = "https://www.okx.com/api/v5/rubik/stat";
/** depthH sits a little inside what OKX serves; pageH = the most hours one answer holds. Both windows are from..to, inclusive. */
export const SERIES = Object.freeze({
  // unit=0 = coins. OKX leaves out both ends of a perp window, hence the 1 ms either side.
  perp: { depthH: 1430, pageH: 100, url: (coin, from, to) => `${RUBIK}/taker-volume-contract?instId=${coin}-USDT-SWAP&period=1H&unit=0&limit=100&begin=${from - 1}&end=${to + 1}` },
  spot: { depthH: 712, pageH: 720, url: (coin, from, to) => `${RUBIK}/taker-volume?ccy=${coin}&instType=SPOT&period=1H&begin=${from}&end=${to}` },
});
export const TAKER_COINS = ARCHIVE_COINS;           // the 19 coins every strategy trades or is checked on
export const TAKER_RUN_MINUTE = 28;                 // past SETTLE_MS, and after :25's OKX run
export const TAKER_STATE_KEY = "okxtaker:state:v1";
export const takerKey = (series, coin, chunk) => `okxtaker:${series}:${coin}:${chunk}`;
export const MAX_PAGES = 90;                        // a run: 38 newest pages + backfill (~300 pages in all, ~6 runs)
export const BUDGET_MS = 120_000;
export const GAP_MS = 300;
export const OVERLAP_H = 24;                        // stored hours asked for again, to see whether OKX ever changes one
const GIVE_UP_AFTER = 3;                            // answers without an hour before we stop asking for it
const FRESH_H = 6;
const SETTLE_MS = 25 * 60_000;                      // an hour is taken no sooner than this after it closes
export const DAYS_DEFAULT = 30, DAYS_MAX = 90;

/** The newest hour OKX has settled (its OPEN time). newestClosed brings 5 minutes of its own. */
export const newestSettled = (now) => newestClosed(now - (SETTLE_MS - 5 * 60_000));

const kvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;
const why = (e) => String(e?.message || e).slice(0, 120);
const readState = (kv) => readJsonStrict(kv, TAKER_STATE_KEY, { empty: { at: null, series: {} }, isShape: (v) => !!v?.series && typeof v.series === "object" });
/** A venue's number, or NaN. null and "" are unread (Number() would make them 0). */
const num = (v) => (v == null || v === "" ? NaN : Number(v));
const round = (x) => Number(x.toPrecision(9));

/**
 * OKX's [time, sell, buy] rows → ascending, settled bars only. A bad row is dropped, never read as 0. A side at exactly 0 is an
 * unfinished answer, not a quiet hour (see the top): that hour is left missing and asked for again, never stored.
 */
export function takerRows(data, now) {
  const last = newestSettled(now), out = new Map();
  for (const r of Array.isArray(data) ? data : []) {
    const t = num(r?.[0]), sell = num(r?.[1]), buy = num(r?.[2]);
    if (!(t > 0) || t % H !== 0 || t > last || !(buy > 0 && buy < Infinity) || !(sell > 0 && sell < Infinity)) continue;
    out.set(t, { t, buy: round(buy), sell: round(sell) });
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** One chunk, never shorter than what we know was stored: a short read would lose the rest at the next write. */
async function readChunk(kv, key, atLeast) {
  const rows = await readSeriesStrict(kv, key);
  if (rows.length < atLeast) throw new SeriesUnread(key, `holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

/** Closed hours OKX still serves that we don't hold, newest first. */
function missing(s, now) {
  const top = newestSettled(now), out = [];
  for (let i = 0; i < SERIES[s.series].depthH; i++) if (!s.rows.has(top - i * H)) out.push(top - i * H);
  return out;
}

async function load(kv, series, coin, was = {}, now) {
  const floor = newestSettled(now) - SERIES[series].depthH * H, chunks = { ...was.chunks }, rows = new Map();
  for (const id of new Set([chunkOf(floor), chunkOf(now)])) {
    const got = await readChunk(kv, takerKey(series, coin, id), chunks[id] || 0);
    for (const r of got) rows.set(r.t, r);
    if (got.length) chunks[id] = got.length;
  }
  return { series, coin, rows, chunks, touched: new Set(), asked: new Set(), added: 0, changed: 0, error: null,
    from: was.from ?? null, absent: Object.fromEntries(Object.entries(was.absent || {}).filter(([t]) => Number(t) > floor)) };
}

/** One series, one page: the newest missing hour not asked for yet this run, and as many before it as the gap needs. Mutates `s`. */
async function fillPage(s, now, get, since) {
  const spec = SERIES[s.series], want = missing(s, now).filter((t) => !s.asked.has(t) && (s.absent[t] || 0) < GIVE_UP_AFTER);
  if (!want.length) return "full";
  const to = want[0], from = Math.max(to - (spec.pageH - 1) * H, Math.min(want.at(-1), to - (OVERLAP_H - 1) * H));
  const r = await okxGetAll([spec.url(s.coin, from, to)], get);
  for (let t = to; t >= from; t -= H) s.asked.add(t); // an hour that isn't ready must not hold up the backfill behind it
  if (!r.ok) { s.error = `${r.reason}, ${r.attempts} tries`; return "failed"; }
  const rows = takerRows(r.json[0].data, now).filter((x) => x.t >= from && x.t <= to);
  // 24 hours or more without one row is a broken answer, not a quiet market: it never counts against those hours.
  if (!rows.length) { s.error = "answered without a usable row"; return "failed"; }
  s.error = null;
  for (const row of rows) {
    const old = s.rows.get(row.t);
    if (!old) { s.rows.set(row.t, isLate(row.t, now, since) ? { ...row, late: true } : row); s.touched.add(chunkOf(row.t)); s.added++; delete s.absent[row.t]; }
    else if (old.buy !== row.buy || old.sell !== row.sell) s.changed++;
  }
  // The last few hours may simply not be published yet, so they are always asked for again.
  for (let t = Math.min(to, newestSettled(now) - FRESH_H * H); t >= from; t -= H) if (!s.rows.has(t)) s.absent[t] = (s.absent[t] || 0) + 1;
  return "read";
}

/** Writes the chunks this run added to, and returns the series' line in the state. */
async function save(kv, s, now) {
  const all = [...s.rows.values()].sort((a, b) => a.t - b.t);
  for (const id of s.touched) {
    const rows = all.filter((r) => chunkOf(r.t) === id);
    await kv.put(takerKey(s.series, s.coin, id), JSON.stringify(rows));
    s.chunks[id] = rows.length;
  }
  return { chunks: s.chunks, from: Math.min(s.from ?? Infinity, all[0]?.t ?? Infinity), to: all.at(-1)?.t ?? null, missing: missing(s, now).length,
    late: all.filter((r) => r.late).length, changed: s.changed, absent: s.absent, error: s.error };
}

/**
 * One run (hourly at :28). Every series gets its newest page first, then the pages left go round again. The order starts one
 * series later each hour, so a run cut short never starves the same ones. `ok` = every series is up to date.
 */
export async function runOkxTaker(env, { now = Date.now(), lock, coins = TAKER_COINS, fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = Date.now, random = Math.random } = {}) {
  if (typeof lock !== "function") throw new Error("runOkxTaker needs the NexusLock lease");
  const kv = kvOf(env);
  return lock(LOCK_KEYS.okxTaker(), async () => {
    const deadline = clock() + BUDGET_MS;
    const get = { tries: 3, fetchImpl, sleep, random, deadline, now: clock };
    const prev = await readState(kv), since = Number.isFinite(prev.lateSince) ? prev.lateSince : now;
    const was = (series, coin) => prev.series[series]?.[coin];
    const state = { at: now, lateSince: since, series: Object.fromEntries(Object.keys(SERIES).map((k) => [k, { ...prev.series[k] }])) };
    const jobs = coins.flatMap((coin) => Object.keys(SERIES).map((series) => ({ series, coin })));
    const open = [];
    await Promise.all(jobs.map(async ({ series, coin }, i) => {
      try { open[i] = await load(kv, series, coin, was(series, coin), now); }
      catch (e) { state.series[series][coin] = { ...was(series, coin), error: why(e) }; console.error("[okx-taker]", series, coin, why(e)); } // never rebuilt from a misread
    }));
    const k = Math.floor(now / H) % Math.max(1, jobs.length);
    let todo = [...open.slice(k), ...open.slice(0, k)].filter(Boolean), pages = 0;
    while (todo.length && pages < MAX_PAGES && clock() < deadline) {
      const again = [];
      for (const s of todo) {
        if (pages >= MAX_PAGES || clock() >= deadline) break;
        const did = await fillPage(s, now, get, since);
        if (did === "full") continue;
        pages++;
        if (did === "read") again.push(s); // a refused series waits for the next hour
        await sleep(GAP_MS);
      }
      todo = again;
    }
    let added = 0;
    for (const s of open.filter(Boolean)) {
      try { state.series[s.series][s.coin] = await save(kv, s, now); added += s.added; }
      catch (e) { state.series[s.series][s.coin] = { ...was(s.series, s.coin), error: why(e) }; console.error("[okx-taker]", s.series, s.coin, why(e)); }
    }
    await kv.put(TAKER_STATE_KEY, JSON.stringify(state));
    const behind = jobs.filter(({ series, coin }) => !(state.series[series][coin]?.to >= newestSettled(now) - FRESH_H * H)).map((j) => `${j.series}:${j.coin}`);
    return { ok: behind.length === 0, pages, added, behind, missing: jobs.reduce((a, j) => a + (state.series[j.series][j.coin]?.missing || 0), 0) };
  });
}

/** One series over [from, to], for a future read. Throws on a chunk that is unreadable or shorter than what was stored. */
export async function readOkxTaker(kv, series, coin, { from = 0, to = Infinity } = {}) {
  const chunks = (await readState(kv)).series[series]?.[coin]?.chunks || {};
  const first = chunkOf(from), last = Number.isFinite(to) ? chunkOf(to) : "9999Q9";
  const ids = Object.keys(chunks).filter((id) => id >= first && id <= last).sort();
  return (await Promise.all(ids.map((id) => readChunk(kv, takerKey(series, coin, id), chunks[id])))).flat().filter((r) => r.t >= from && r.t <= to);
}

const NOTE = "OKX taker volume in coins, hourly: perp = the coin's USDT perp, spot = every OKX spot pair of the coin. Recording only: no strategy reads it. t = the bar's open; its value is known at t + 1h. late = recorded more than 2h after its bar closed.";

/** GET /intel/okx-taker (how complete each series is) and /intel/okx-taker/:coin?days=30 (the rows). Read-only, public market data. */
export async function handleOkxTaker(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "okx-taker" && parts.length <= 3 && request.method === "GET")) return null;
  const kv = kvOf(env);
  if (!parts[2]) {
    try {
      const s = await readState(kv), view = (x) => (x ? { rows: Object.values(x.chunks || {}).reduce((a, n) => a + n, 0), from: x.from ?? null, to: x.to ?? null,
        missing: x.missing ?? null, late: x.late ?? null, changed: x.changed ?? null, error: x.error ?? null } : null);
      const coins = Object.fromEntries(TAKER_COINS.map((c) => [c, Object.fromEntries(Object.keys(SERIES).map((k) => [k, view(s.series[k]?.[c])]))]));
      return json({ at: s.at, lateSince: s.lateSince ?? null, coins, note: NOTE }, request);
    } catch (e) { console.error("[okx-taker] read failed:", why(e)); return json({ error: "unread" }, request, 503); }
  }
  const coin = String(parts[2]).toUpperCase();
  if (!TAKER_COINS.includes(coin)) return json({ error: "coin not recorded", coins: TAKER_COINS }, request, 404);
  const days = Math.min(DAYS_MAX, Math.max(1, Number(new URL(request.url).searchParams.get("days")) || DAYS_DEFAULT)), unread = [];
  const part = async (series) => { try { return await readOkxTaker(kv, series, coin, { from: now - days * DAY }); } catch (e) { unread.push(series); console.error("[okx-taker]", series, coin, why(e)); return null; } };
  const [perp, spot] = await Promise.all([part("perp"), part("spot")]);
  return json({ coin, days, perp, spot, unread, note: NOTE }, request, unread.length === 2 ? 503 : 200);
}
