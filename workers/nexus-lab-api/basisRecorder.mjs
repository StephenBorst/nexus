// basis:hist:{COIN} — the hourly OKX spot-perp basis, recorded so a refused call doesn't cost the hour (borst 2026-12-22).
//
// What went wrong: the recorder asked OKX for two tickers PER COIN (34 calls an hour, up to 4 tries a pair in ~10 s) and
// OKX answers our shared Cloudflare egress with "Too Many Requests" much of the time. Coverage fell from ~88% of hours
// to ~70% on 2026-12-15; the losses hit different coins each hour, so basis_relative_fade had its 7-of-9 coin group in
// only 99 of 168 hours.
//
// Now: TWO calls hold every coin (`/market/tickers` for SPOT and SWAP), retried over three runs spread across the hour
// (:17, :21, :25), then the old per-coin pair for whatever is still missing. The value is the same one: last perp trade
// vs last spot trade, through the same computeBasisPct (measured 2026-12-22: the two ways differ by 0.0037 points on
// average, the per-coin way differs from itself 0.3 s later by 0.0034). Same key, same row {t, basisPct}, same 2,200 cap.
//
// An hour is recovered only while it is still OPEN. A row joins hour round(t / 1h), and the brain acts on basis hours
// once they close at h + 30 min (basisRelativeFade.mjs BASIS_ROW_FINAL_MS), so nothing is written past WRITE_UNTIL_MS.
// Past hours are NEVER put back, though OKX's minute candles could rebuild them: the reads rank each hour against the 30
// days before it, so a refilled hour moves events that are already graded (study: docs/research/read-pipeline.md).
//
// One row per coin per hour bucket, never two (the last row in an hour wins, so a second one would rewrite the first).
import { computeBasisPct, coinToSpot, OKX_TICKER } from "./flow.mjs";
import { okxGetAll } from "./okx.mjs";
import { readJsonStrict, readSeriesStrict } from "./strictRead.mjs";
import { BASIS_GROUP_COINS, BASIS_RELATIVE_FADE } from "./basisRelativeFade.mjs";
import { FLOW_COINS } from "../../app/lib/recordedUniverse.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { json } from "./shared.mjs";

const H = 3600_000, MIN = 60_000;
export const OKX_TICKERS = "https://www.okx.com/api/v5/market/tickers";
export const BASIS_RUN_MINUTES = Object.freeze([17, 21, 25]);
export const RUN_BUDGET_MS = 140_000;      // a run ends ~100 s before the next starts, past KV's ~60 s read lag
export const WRITE_UNTIL_MS = 28.5 * MIN;  // no row later than h + 28:30, so it is readable when the hour closes at h + 30
export const LIST_TRIES = 10;              // ~45 s of backoff, then the per-coin pairs
export const COIN_GAP_MS = 300;
export const ROW_CAP = 2200;
export const COVERAGE_H = 24;
export const COVERAGE_MIN = 0.9;           // every coin: at least 22 of its last 24 hours
export const BASIS_STATE_KEY = "basisrec:state:v1";
export const basisKey = (coin) => `basis:hist:${coin}`;

/** The two lists → { COIN: basisPct | null }. A coin missing from either list, or a bad tick, is null, never 0. */
export function basisFromLists(spotRows, swapRows, coins) {
  const by = (rows) => new Map((Array.isArray(rows) ? rows : []).map((r) => [r?.instId, r?.last]));
  const s = by(spotRows), p = by(swapRows);
  return Object.fromEntries(coins.map((c) => [c, computeBasisPct(s.get(coinToSpot(c)), p.get(`${coinToSpot(c)}-SWAP`))]));
}

/** How many of the last COVERAGE_H hours (this one included) each coin holds, and how many had the group's 7 of 9. */
export function coverageOf(hoursByCoin, hour, group = BASIS_GROUP_COINS, minGroup = BASIS_RELATIVE_FADE.basisMinGroup) {
  const hours = Array.from({ length: COVERAGE_H }, (_, i) => hour - i);
  const coins = Object.fromEntries(Object.entries(hoursByCoin).map(([c, set]) => [c, set ? hours.filter((h) => set.has(h)).length : null]));
  const groupHours = hours.filter((h) => group.filter((c) => hoursByCoin[c]?.has(h)).length >= minGroup).length;
  const low = Object.keys(coins).filter((c) => !(coins[c] >= COVERAGE_MIN * COVERAGE_H));
  return { hours: COVERAGE_H, coins, groupHours, low };
}

/**
 * One run. Records this hour for every coin that has no row in it yet. `ok` = every coin holds ≥ 90% of its last 24
 * hours, the only case the job is stamped (jobBeats.mjs `basis`), so a drop in coverage alerts the owner.
 */
export async function runBasis(env, { coins = FLOW_COINS, fetchImpl = globalThis.fetch, clock = Date.now, random = Math.random,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  const started = clock(), hour = hourBucket(started), closes = hour * H + WRITE_UNTIL_MS;
  const deadline = Math.min(started + RUN_BUDGET_MS, closes);
  if (started >= closes) return { ok: false, skipped: "hour closing" };
  const prev = await readJsonStrict(kv, BASIS_STATE_KEY, { empty: null }).catch(() => null); // only a shortcut
  if (prev?.hour === hour && prev.missing?.length === 0) return { ok: !prev.coverage.low.length, skipped: "hour complete" };

  const series = new Map(), unread = [], errors = [];
  await Promise.all(coins.map(async (c) => {
    try { series.set(c, await readSeriesStrict(kv, basisKey(c))); } catch (e) { unread.push(c); errors.push(String(e?.message || e)); }
  }));
  const has = (c) => series.get(c).slice(-5).some((r) => hourBucket(r?.t) === hour);
  let todo = coins.filter((c) => series.has(c) && !has(c)), added = 0;
  const get = { fetchImpl, sleep, random, deadline, now: clock };

  const save = async (c, basisPct) => {
    const t = clock();
    if (basisPct == null || t >= closes) return;
    const rows = [...series.get(c), { t, basisPct }].slice(-ROW_CAP);
    try { await kv.put(basisKey(c), JSON.stringify(rows)); series.set(c, rows); added++; } catch (e) { errors.push(`${c} write: ${String(e?.message || e).slice(0, 80)}`); }
  };
  let listTries = 0;
  if (todo.length) {
    const r = await okxGetAll([`${OKX_TICKERS}?instType=SPOT`, `${OKX_TICKERS}?instType=SWAP`], { ...get, tries: LIST_TRIES });
    listTries = r.attempts;
    if (r.ok) {
      const b = basisFromLists(r.json[0].data, r.json[1].data, todo);
      await Promise.all(todo.map((c) => save(c, b[c])));
    } else errors.push(`lists: ${r.reason}, ${r.attempts} tries`);
    todo = todo.filter((c) => !has(c));
  }
  for (const c of todo) {
    if (clock() >= deadline) break;
    const spot = coinToSpot(c);
    const r = await okxGetAll([`${OKX_TICKER}?instId=${spot}`, `${OKX_TICKER}?instId=${spot}-SWAP`], { ...get, tries: 2 });
    if (r.ok) await save(c, computeBasisPct(r.json[0].data?.[0]?.last, r.json[1].data?.[0]?.last));
    else errors.push(`${c}: ${r.reason}`);
    await sleep(COIN_GAP_MS);
  }

  const missing = coins.filter((c) => !series.has(c) || !has(c));
  const coverage = coverageOf(Object.fromEntries(coins.map((c) => [c, series.has(c) ? new Set(series.get(c).slice(-60).map((r) => hourBucket(r.t))) : null])), hour);
  await kv.put(BASIS_STATE_KEY, JSON.stringify({ at: clock(), hour, missing, coverage, errors: errors.slice(0, 5) }));
  return { ok: coverage.low.length === 0, added, missing, unread, listTries, low: coverage.low, groupHours: coverage.groupHours, errors: errors.slice(0, 5) };
}

const NOTE = "How many of the last 24 hours each coin's OKX basis was recorded. groupHours = hours with at least 7 of the 9 group coins, which basis_relative_fade needs. Below 22 of 24 on any coin, the owner is alerted. Lost hours are never put back.";

/** GET /intel/basis-coverage. Read-only: counts, no market read. */
export async function handleBasisCoverage(parts, request, env) {
  if (!(parts[0] === "intel" && parts[1] === "basis-coverage" && !parts[2] && request.method === "GET")) return null;
  try {
    const s = await readJsonStrict(env.NEXUS_AGENT || env.LAB_STORE, BASIS_STATE_KEY, { empty: null });
    if (!s) return json({ at: null, note: `No run recorded yet. ${NOTE}` }, request);
    return json({ at: s.at, hour: new Date(s.hour * H).toISOString(), missingThisHour: s.missing, ...s.coverage, errors: s.errors, note: NOTE }, request);
  } catch (e) { console.error("[basis] coverage read failed:", String(e?.message || e)); return json({ error: "unread" }, request, 503); }
}
