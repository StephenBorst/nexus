// okxoi:hist:{COIN} — hourly open interest on OKX's USDT perps (borst 2026-12-22, "OKX OI recorder (for C)").
// Read by ONE registered read, oi_coil_break_okx (signed 2026-12-22, batch13-oi-coil-break-okx-prereg.md), through
// READ_SERIES (registeredReadLive.mjs) and the scoreboard's loader; no other rule reads it (test-pinned).
// Our recorded oi:hist is Orderly's own open interest and never moves to this series.
//
// Source: `GET /api/v5/rubik/stat/contracts/open-interest-history?instId=BTC-USDT-SWAP&period=1H` (public, keyless).
// Rows newest first: [ts, oi in contracts, oiCcy in coins, oiUsd]; ≤ 100 a page; `end` = rows EARLIER than it (exclusive);
// OKX keeps the last 1,440 bars (60 days). Read live 2026-12-22.
//
// The bar at `ts` is still MOVING until ts + 1h (a new bar opens as a copy of the last one), so only a closed bar is
// stored, and `t` is OKX's own ts, the bar's OPEN: the value is known at t + 1h. A read must stamp its event there.
//
// OKX answers our Worker but refuses many calls in a burst (shared Cloudflare egress), and a one-shot hourly reading
// loses that hour for good (basis:hist). This endpoint has history, so each run asks for the newest hour it is MISSING:
// a refused hour, an outage up to 60 days and the first backfill are all the same step, done until nothing is missing.
// The series is never trimmed (~0.5 MB a coin a year). histArchive.mjs copies it like every series the scoreboard loads.
//
// LATE rows (borst 2026-12-22): a refused hour refilled later is right, but nobody had it at the time. A row recorded more
// than OKX_OI_LATE_MS after its bar closed is stored with `late: true`, for good, so a read can leave it out of its grade the
// way its live run had to. Judged only for bars closing from `lateSince` on (this rule's first run): older hours are the
// one-time backfill or were stored unmarked, and nobody can say now when they came. They carry no mark.
import { okxGetAll } from "./okx.mjs";
import { readJsonStrict, readSeriesStrict } from "./strictRead.mjs";
import { ARCHIVE_COINS } from "./histArchive.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";

const H = 3600_000;
export const OKX_OI_URL = "https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-history";
export const OKX_OI_COINS = ARCHIVE_COINS;          // the 11 main-card coins + the holdout: every coin the scoreboard grades
export const OKX_OI_RUN_MINUTE = 11;                // away from :17 (the hourly OKX burst: basis, CVD, liquidations)
export const OKX_OI_STATE_KEY = "okxoi:state:v1";
export const okxOiKey = (coin) => `okxoi:hist:${coin}`;
export const PAGE = 100;
export const DEPTH_H = 1430;                        // a little inside OKX's 1,440, whose oldest bar leaves every hour
export const MAX_PAGES = 60;                        // a run: 19 newest pages + backfill (first backfill ≈ 285 pages, ~7 runs)
export const BUDGET_MS = 120_000;
export const GAP_MS = 300;
const CLOSE_LAG_MS = 5 * 60_000;                    // a bar counts as closed 5 min after its hour
export const OKX_OI_LATE_MS = 2 * H;               // the read's own limit (explorerReads.mjs), pinned equal by test
const GIVE_UP_AFTER = 3;                            // answers that didn't hold an hour before we stop asking for it
const FRESH_H = 6;

const hourOf = (t) => Math.floor(t / H) * H;
/** The newest bar that is closed (its OPEN time). */
export const newestClosed = (now) => hourOf(now - CLOSE_LAG_MS) - H;

/** OKX's reply → [{ t, coin, usd }] ascending, closed bars only. A malformed row is dropped, never read as 0. */
export function okxOiRows(data, now) {
  const last = newestClosed(now), out = new Map();
  for (const r of Array.isArray(data) ? data : []) {
    const t = Number(r?.[0]), coin = Number(r?.[2]), usd = Number(r?.[3]);
    if (!Number.isFinite(t) || t % H !== 0 || t > last || !(coin > 0) || !(usd > 0)) continue;
    out.set(t, { t, coin: Math.round(coin * 1e4) / 1e4, usd: Math.round(usd) });
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** Closed hours OKX still serves that we don't hold, newest first. */
export function missingHours(have, now) {
  const top = newestClosed(now), out = [];
  for (let i = 0; i < DEPTH_H; i++) if (!have.has(top - i * H)) out.push(top - i * H);
  return out;
}

/** Did a bar recorded at `at` come too late to trade on? Bars that closed before `since` aren't judged. */
export const isLate = (t, at, since) => t + H >= since && at > t + H + OKX_OI_LATE_MS;

/** How a coin's hours since `since` arrived: in time, late, or past the limit and still not here. */
export function arrivals(rows, now, since) {
  const out = { inTime: 0, late: 0, stillMissing: 0 };
  for (const r of rows.values()) if (r.t + H >= since) out[r.late ? "late" : "inTime"]++;
  for (let t = hourOf(since + H - 1) - H; t <= newestClosed(now); t += H) if (!rows.has(t) && isLate(t, now, since)) out.stillMissing++;
  return out;
}

/**
 * One coin, one page: the newest missing hour and the 99 before it. Mutates `s` (rows by hour + its state).
 * A stored hour is never rewritten: a different value for it is counted in `changed` (this run's) and dropped.
 */
async function fillPage(coin, s, now, get, since) {
  const want = missingHours(s.rows, now).find((t) => (s.absent[t] || 0) < GIVE_UP_AFTER);
  if (want == null) return "full";
  const r = await okxGetAll([`${OKX_OI_URL}?instId=${coin}-USDT-SWAP&period=1H&limit=${PAGE}&end=${want + H}`], get);
  if (!r.ok) { s.error = `${r.reason}, ${r.attempts} tries`; return "failed"; }
  s.error = null;
  const rows = okxOiRows(r.json[0].data, now);
  for (const row of rows) {
    const old = s.rows.get(row.t);
    if (!old) { s.rows.set(row.t, isLate(row.t, now, since) ? { ...row, late: true } : row); s.added++; delete s.absent[row.t]; }
    else if (old.coin !== row.coin || old.usd !== row.usd) s.changed++;
  }
  // Asked and answered without these hours: a full page covers down to its oldest row, a short one its whole 100 hours.
  // The last few hours may simply not be published yet, so they are always asked for again.
  const full = (r.json[0].data || []).length >= PAGE && rows.length > 0;
  const low = full ? rows[0].t : want - (PAGE - 1) * H;
  for (let t = Math.min(want, newestClosed(now) - FRESH_H * H); t >= low; t -= H) if (!s.rows.has(t)) s.absent[t] = (s.absent[t] || 0) + 1;
  return "read";
}

/**
 * One run (hourly at :11). Every coin gets its newest page first, then the pages left go round the coins again. The order
 * starts one coin later each hour, so a run cut short never starves the same coins. `ok` = every coin is up to date.
 */
export async function runOkxOi(env, { now = Date.now(), lock, coins = OKX_OI_COINS, fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = Date.now, random = Math.random } = {}) {
  if (typeof lock !== "function") throw new Error("runOkxOi needs the NexusLock lease");
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  return lock(LOCK_KEYS.okxOi(), async () => {
    const deadline = clock() + BUDGET_MS;
    const get = { tries: 3, fetchImpl, sleep, random, deadline, now: clock };
    const prev = await readJsonStrict(kv, OKX_OI_STATE_KEY, { empty: { coins: {} }, isShape: (v) => !!v?.coins && typeof v.coins === "object" });
    const since = Number.isFinite(prev.lateSince) ? prev.lateSince : now;
    const state = { at: now, lateSince: since, coins: { ...prev.coins } }, series = new Map(), unread = [];
    for (const coin of coins) {
      try {
        const rows = await readSeriesStrict(kv, okxOiKey(coin));
        const was = prev.coins[coin] || {};
        const floor = newestClosed(now) - DEPTH_H * H;
        series.set(coin, { rows: new Map(rows.map((r) => [r.t, r])), added: 0, changed: 0, error: null,
          absent: Object.fromEntries(Object.entries(was.absent || {}).filter(([t]) => Number(t) > floor)) });
      } catch (e) { unread.push(coin); console.error("[okx-oi]", coin, String(e?.message || e)); } // never rebuilt from a misread
    }
    const k = Math.floor(now / H) % Math.max(1, coins.length);
    let todo = [...coins.slice(k), ...coins.slice(0, k)].filter((c) => series.has(c));
    let pages = 0;
    while (todo.length && pages < MAX_PAGES && clock() < deadline) {
      const again = [];
      for (const coin of todo) {
        if (pages >= MAX_PAGES || clock() >= deadline) break;
        const did = await fillPage(coin, series.get(coin), now, get, since);
        if (did === "full") continue;
        pages++;
        if (did === "read") again.push(coin); // a refused coin waits for the next hour
        await sleep(GAP_MS);
      }
      todo = again;
    }
    let added = 0;
    for (const [coin, s] of series) {
      const rows = [...s.rows.values()].sort((a, b) => a.t - b.t);
      if (s.added) await kv.put(okxOiKey(coin), JSON.stringify(rows));
      added += s.added;
      state.coins[coin] = { rows: rows.length, from: rows[0]?.t ?? null, to: rows.at(-1)?.t ?? null,
        missing: missingHours(s.rows, now).length, changed: s.changed, absent: s.absent, error: s.error,
        arrivals: arrivals(s.rows, now, since) };
    }
    await kv.put(OKX_OI_STATE_KEY, JSON.stringify(state));
    const late = coins.filter((c) => unread.includes(c) || !(state.coins[c]?.to >= newestClosed(now) - FRESH_H * H));
    return { ok: late.length === 0, pages, added, late, missing: coins.reduce((a, c) => a + (state.coins[c]?.missing || 0), 0) };
  });
}

const NOTE = "OKX USDT perps, hourly. Read by one registered read, oi_coil_break_okx (paper only). t = the bar's open; its value is known at t + 1h. late = recorded more than 2h after its bar closed; marked for bars closing from lateSince on.";

/** GET /intel/okx-oi (how complete each coin is) and /intel/okx-oi/:coin (the rows). Read-only, public market data. */
export async function handleOkxOi(parts, request, env) {
  if (!(parts[0] === "intel" && parts[1] === "okx-oi" && parts.length <= 3 && request.method === "GET")) return null;
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  try {
    if (!parts[2]) {
      const s = await readJsonStrict(kv, OKX_OI_STATE_KEY, { empty: { at: null, coins: {} } });
      const coins = Object.fromEntries(OKX_OI_COINS.map((c) => {
        const x = s.coins?.[c];
        return [c, x ? { rows: x.rows, from: x.from, to: x.to, missing: x.missing, changed: x.changed, error: x.error, arrivals: x.arrivals ?? null } : null];
      }));
      return json({ at: s.at, lateSince: s.lateSince ?? null, coins, source: OKX_OI_URL, note: NOTE }, request);
    }
    const coin = String(parts[2]).toUpperCase();
    if (!OKX_OI_COINS.includes(coin)) return json({ error: "coin not recorded", coins: OKX_OI_COINS }, request, 404);
    const rows = await readSeriesStrict(kv, okxOiKey(coin));
    return json({ coin, rows, count: rows.length, note: NOTE }, request);
  } catch (e) { console.error("[okx-oi] read failed:", String(e?.message || e)); return json({ error: "unread" }, request, 503); }
}
