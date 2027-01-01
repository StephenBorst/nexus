// ── Slow Trend: the daily trend, held for a week at a time (2027-01-01; rules and history docs/research/slow-trend.md) ────────
// Once a day, at 00:00 UTC, each of BTC, ETH and SOL gets three votes: is the day's close above or below the close 28, 60 and
// 120 days earlier? The majority is the side. Raw closes, no averages. A position closes when the vote changes, at its stop
// (5× the 4h ATR), or after 7 days, and is opened again at once while the vote still says so. After a stop it waits until the
// vote has changed.
//
// One rule, four users: the scoreboard and the brain (slowTrendEvents, through the registered-read path), the scoring
// (walkTrend, axisbt.mjs) and the agent's own exit (voteOn, nexus-agent-exec). Nobody re-derives a vote.
//
// Nothing here looks ahead: a day is decided on closes already made, its stop on candles already closed. Pure; tested:
// workers/nexus-lab-api/slowTrend.test.mjs.
import { h4Atr14FracAt } from "./atr.mjs";
import { gradedExitLevels } from "./gradedExit.mjs";
import { R_CONTRACT_TREND } from "./rContract.mjs";
import { SEED_CLOSES, SEED_FROM_DAY } from "./slowTrendCloses.mjs";

const H = 3_600_000, DAY_MS = 24 * H;
/** Closes this many days back. */
export const TREND_LOOKBACKS = Object.freeze([28, 60, 120]);
/** Flat until this moment: no position is carried in from before, so the record starts at zero. */
export const TREND_START_MS = Date.parse("2027-01-04T00:00:00Z");
export const TREND_READS = Object.freeze({ slow_trend_btc: "BTC", slow_trend_eth: "ETH", slow_trend_sol: "SOL" });
export const isTrendRead = (read) => typeof read === "string" && Object.hasOwn(TREND_READS, read);

export const dayOf = (ms) => Math.floor(ms / DAY_MS);
export const dayStart = (ms) => dayOf(ms) * DAY_MS;
const hourOf = (ms) => Math.round(ms / H);

/** A UTC day's close for a coin: the frozen list up to its last day, then our own 23:00 UTC hourly candle. null = not recorded. */
export function closeOf(coin, bars, day) {
  const seed = Object.hasOwn(SEED_CLOSES, coin) ? SEED_CLOSES[coin] : null;
  if (!seed || day < SEED_FROM_DAY) return null;
  const i = day - SEED_FROM_DAY;
  const c = i < seed.length ? seed[i] : Number(bars?.get(day * 24 + 23)?.c);
  return c > 0 ? c : null;
}

/** The side for a UTC day, decided at its first moment on closes already made. null = a close is missing: no decision, never a guess. */
export function voteOn(coin, bars, day) {
  const last = closeOf(coin, bars, day - 1);
  if (last == null) return null;
  let v = 0;
  for (const n of TREND_LOOKBACKS) {
    const then = closeOf(coin, bars, day - 1 - n);
    if (then == null) return null;
    v += Math.sign(last - then);
  }
  return v > 0 ? "LONG" : v < 0 ? "SHORT" : null;
}

/** Hour → candle, the last row of an hour winning (axisbt candlesByHour's own map). */
export function barsOf(rows) {
  const m = new Map();
  for (const c of rows || []) if (c && Number.isFinite(c.c) && c.c > 0) m.set(hourOf(c.t), c);
  return m;
}

/** A contract with this coin's votes on it, for scoring. Every contract that doesn't close on a turn comes back as the SAME object. */
export const withVotes = (contract, coin, bars) => (contract?.turn === true ? { ...contract, voteOf: (day) => voteOn(String(coin || "").toUpperCase(), bars, day) } : contract);

const LAST_HOUR = new WeakMap();
function lastHourOf(bars) {
  const seen = LAST_HOUR.get(bars);
  if (seen?.size === bars.size) return seen.h;
  let h = -Infinity;
  for (const k of bars.keys()) if (k > h) h = k;
  LAST_HOUR.set(bars, { size: bars.size, h });
  return h;
}

/**
 * One trade from `h0` (an hour) at `entry`, walked hour by hour to its end. null = it can't be scored (no votes for this coin, no
 * vote that day, no ATR, or a stop past the sanity bound).
 *   stop    the candle's high or low reaches it. A candle that opens past it closes at that open.
 *   turn    at 00:00 UTC the vote isn't what it was at the entry
 *   time    `maxHoldH` hours after the entry, at what the trade is really worth then
 * A turn and the time limit close at the open of that hour. An hour with no candle can't be checked for the stop.
 * @returns {null | { h: number|null, reason: "SL"|"TURN"|"TIMEOUT"|null, px: number|null, slPercent: number, r: number|null, done: boolean }}
 *   h / reason null = still open on these candles; px null = it has ended and that hour's candle isn't in yet
 */
export function walkTrend(bars, h0, side, entry, contract) {
  const day0 = Math.floor(h0 / 24), vote0 = contract?.voteOf?.(day0) ?? null;
  if (!bars?.size || !(entry > 0) || !vote0) return null;
  const lv = gradedExitLevels(h4Atr14FracAt(bars, h0 - 1), contract); // closed candles only: the hour of the entry isn't one yet
  if (!lv) return null;
  const sign = side === "LONG" ? 1 : -1, stop = entry * (1 - sign * lv.slPercent / 100), last = lastHourOf(bars);
  const end = (h, reason, px) => ({ h, reason, px, slPercent: lv.slPercent, r: px == null ? null : sign * (px / entry - 1) * 100 / lv.slPercent, done: px != null });
  const openFrom = (h) => { for (let k = h; k <= last; k++) { const b = bars.get(k); if (b) return b.o > 0 ? b.o : b.c; } return null; };
  for (let h = h0; h <= last + 1; h++) {
    if (h > h0 && h % 24 === 0) { const v = contract.voteOf(h / 24); if (v && v !== vote0) return end(h, "TURN", openFrom(h)); }
    if (h - h0 >= contract.maxHoldH) return end(h, "TIMEOUT", openFrom(h));
    const b = bars.get(h);
    if (!b) continue;
    if (sign * ((sign > 0 ? b.l : b.h) - stop) <= 0) return end(h, "SL", b.o > 0 && sign * (b.o - stop) < 0 ? b.o : stop);
  }
  return end(null, null, null);
}

/**
 * Every trade since TREND_START_MS on one coin, in order: [{ t, side }]. Walks forward from flat, so adding candles never changes
 * a trade already listed. `priceAt(h)` = the price a trade opens at (the scoreboard's own), else that hour's open. `voteOf` = other votes (the multi-year
 * test runs this same walk on years we never recorded).
 */
export function slowTrendEvents(coin, bars, priceAt, { startMs = TREND_START_MS, voteOf = null } = {}) {
  const out = [];
  if (!bars?.size || !(voteOf || Object.hasOwn(SEED_CLOSES, coin))) return out;
  const c = voteOf ? { ...R_CONTRACT_TREND, voteOf } : withVotes(R_CONTRACT_TREND, coin, bars), lastDay = Math.floor((lastHourOf(bars) + 1) / 24);
  let open = null, barred = null; // barred = the side a stop closed, until the vote has been something else
  for (let day = dayOf(startMs); day <= lastDay; day++) {
    const h = day * 24;
    if (open && open.end.h != null && open.end.h <= h) { if (open.end.reason === "SL") barred = open.side; open = null; }
    const vote = c.voteOf(day);
    if (!vote) continue;
    if (barred && vote !== barred) barred = null;
    if (open || barred) continue;
    const px = priceAt?.(h) > 0 ? priceAt(h) : bars.get(h)?.o;
    const end = walkTrend(bars, h, vote, px > 0 ? px : closeOf(coin, bars, day - 1), c);
    if (!end) continue;
    open = { side: vote, end };
    out.push({ t: h * H, side: vote });
  }
  return out;
}

// ── The agent's own side of it (nexus-agent-exec) ────────────────────────────────────────────────────────────────────
/** Has the vote been anything but `side` on a day after `sinceDay`, up to and including `day`? null = a day in between can't be read and
 *  no other one answers. */
export function votedOtherwise(coin, bars, side, sinceDay, day) {
  let unread = false;
  for (let d = sinceDay + 1; d <= day; d++) { const v = voteOn(coin, bars, d); if (v && v !== side) return true; if (!v) unread = true; }
  return unread ? null : false;
}
