// ── Any registered read, run by the brain for a PAPER wallet (house paper runs, step 2, borst 2026-11-17) ───────────
// One rule, two users: the brain runs the scoreboard's OWN generator for a read (explorerReads.mjs EXPLORER_GENS, the
// bodies axisbt grades), on the hourly series the brain itself records, called the way the scoreboard calls it
// (axisbt buildEvents: a coin needs an OI price spine, the generator gets (coinSet, priceByHour(oiHist), ctx) with
// BTC's candles as context). Nothing here re-derives a rule. Parity: registeredReadLive.test.mjs, read by read.
//
// Live timing, as level_reclaim / oi_div_reversal_4h: an event fires for READ_LIVE.maxAgeMs (1h) after its stamp (the
// grader enters at that hour's price), and exec takes each event once (its `t` is the signal's `sourceT`). Only rows
// the brain has by `now` count (a candle once closed, any other row once written). Inputs that stopped growing sit out
// with the reason: never a guess.
//
// PAPER ONLY, by construction: there is no live lift for this mode. Going live with a read is its own review, after
// its paper run has been judged (live-money-review.md).
//
// relative_reversal (batch 10, 2026-12-18) reads the 11 main-card coins' median 24h move (ctx.basket24). The brain builds
// it from the same 11 coins' oi:hist (it loads them for this read whatever the config watches: `coinsFor`) with `asOf`:
// an hour counts only once its rows are final (relativeReversal.mjs), so the brain never fires on a median the
// scoreboard won't see. Any of the 11 not loaded (or unread in the tick) = the read sits out on every coin, said.
//
// basis_relative_fade (batch 11, 2026-12-19) reads the nine basis coins' median basis (ctx.basisGroup, basisRelativeFade.mjs).
// The brain loads the nine for it (`coinsFor`) and runs it on CLOSED basis hours only (h + 30 min): a basis hour takes its
// LAST row, so it is read only once no row can join it. All nine or none, said.
//
// oi_coil_break_okx (batch 13, 2026-12-22) reads OKX's open interest (okxoi:hist). No rows, or none for OKX_OI_QUIET_MS =
// it sits out and says so, never on Orderly's open interest. The limit is longer than an event can outlive its last OKX
// value (coil + 12h to break + 1h to close + 1h live), so sitting out never skips an event the scoreboard grades.
//
// xs_regime_momo (batch 14, 2026-12-23) ranks the ten main-card coins against BTC (ctx.xs, xsRegimeMomo.mjs). It loads the
// same 11 coins (`coinsFor`) and sits out unless all are there. Closed candles only, and an hour any of them lacks has no
// ranking, so a late candle can only delay an event, never invent one.
//
// rsi_reset_deep (2026-11-19): its rule moved unchanged to app/lib/rsiReset.mjs; the brain runs it through
// rsiResetDeepAtStamp, which emits each event at its own row instead of one row later (the generator's loop bound),
// exactly the events the generator emits once the next row lands (rsiReset.test.mjs).
import { EXPLORER_GENS, EXPLORER_READS, OKX_OI_READS, okxOiByHour } from "./explorerReads.mjs";
import { rsiResetDeepAtStamp } from "../../app/lib/rsiReset.mjs";
import { hourBucket, priceByHour } from "../../app/lib/basisStack.mjs";
import { BASKET_COINS, BASKET_READS, RELATIVE_REVERSAL, basketContext } from "./relativeReversal.mjs";
import { BASIS_GROUP_COINS, BASIS_GROUP_READS, BASIS_RELATIVE_FADE, basisGroupContext, finalBasisRows } from "./basisRelativeFade.mjs";
import { XS_READS, xsContext } from "./xsRegimeMomo.mjs";
import { isStopped } from "../../app/lib/readPipeline.mjs";
import { placesNoOrders } from "../../app/lib/dryRun.mjs";

const H = 3600000;
export const REGISTERED_READ_MODE = "REGISTERED_READ";
export const READ_LIVE = Object.freeze({ maxAgeMs: H, staleMs: 3 * H });
export const OKX_OI_QUIET_MS = 14 * H;
/** What the brain runs for each read: the shared bodies the scoreboard grades (explorerReads.mjs), and rsi_reset_deep's. */
export const BRAIN_GENS = Object.freeze({ ...EXPLORER_GENS, rsi_reset_deep: rsiResetDeepAtStamp });
/** The reads this mode can run: every registered read. */
export const BRAIN_READS = Object.freeze(Object.keys(BRAIN_GENS));
const LABEL = { ...Object.fromEntries(EXPLORER_READS.map((r) => [r.name, r.label])), rsi_reset_deep: "RSI reset below 45 in an uptrend" };
/** The hourly series a coin set carries, as the scoreboard loads them (lab-api buildAxisScorecard) and the KV key of each. */
export const READ_SERIES = Object.freeze({
  oiHist: (c) => `oi:hist:PERP_${c}_USDC`,
  candleHist: (c) => `candle:hist:PERP_${c}_USDC`,
  cvdHist: (c) => `cvd:hist:${c}`,
  smHist: (c) => `sm:hist:${c}`,
  basisHist: (c) => `basis:hist:${c}`,
  liqHist: (c) => `liq:hist:${c}`,
  spotCvdHist: (c) => `spotcvd:hist:${c}`,
  okxOiHist: (c) => `okxoi:hist:${c}`, // OKX open interest (okxOi.mjs), read only by oi_coil_break_okx
});
/** The series one read needs loaded: OKX open interest only for the reads that use it, so a failed OKX read never makes any
 *  other read sit a coin out (or go unread in parity). */
export const seriesFor = (read) => Object.keys(READ_SERIES).filter((k) => k !== "okxOiHist" || OKX_OI_READS.includes(read));

export const usesRegisteredRead = (config) => config?.signalMode === REGISTERED_READ_MODE;
/** The reads that need all 11 main-card coins loaded, or they sit out. */
export const GROUP_READS = Object.freeze([...BASKET_READS, ...XS_READS]);
/** How many of its group's markets each group read still needs recorded every hour before it can fire at all. A delisted coin
 *  keeps its old rows, so it still counts as loaded above, but no new hour has a value for it: relative_reversal takes the
 *  median of the rest, a ranking of all ten can't be made. The ops alert reads this (unreadMarkets.mjs); a new group read
 *  adds its line, and registeredReadLive.test.mjs proves each number by cutting coins off. basis_relative_fade isn't here:
 *  its nine-coin median is OKX's basis, not an Orderly market. */
export const READ_GROUP_MIN = Object.freeze({
  relative_reversal: Object.freeze({ coins: BASKET_COINS, min: RELATIVE_REVERSAL.minBasket }),
  xs_regime_momo: Object.freeze({ coins: BASKET_COINS, min: BASKET_COINS.length }),
});
/** The coins a tick must load to run these reads on the watched coins: the watched ones, BTC (context), and the 11
 * main-card coins when a read needs the basket or the strength ranking (`GROUP_READS`), the nine basis coins when a read needs the basis group. */
export function coinsFor(reads, watched) {
  const need = new Set([...(watched || []).map((c) => String(c).toUpperCase()), "BTC"]);
  if ((reads || []).some((r) => GROUP_READS.includes(r))) for (const c of BASKET_COINS) need.add(c);
  if ((reads || []).some((r) => BASIS_GROUP_READS.includes(r))) for (const c of BASIS_GROUP_COINS) need.add(c);
  return [...need];
}
/** null = the brain may run it for this config; else why it sits out. */
export function registeredReadRefusal(config) {
  if (!usesRegisteredRead(config)) return null;
  if (!placesNoOrders(config.mode)) return "registered reads run on paper only: no live trading without the read's own review";
  if (config.invertSignal) return "an inverted read is a new read: register it first";
  if (!BRAIN_READS.includes(config.read)) return `${config.read ? String(config.read).slice(0, 40) : "no read"} is not a registered read the brain runs`;
  if (isStopped(config.read)) return `${config.read} is stopped`;
  return null;
}

// axisbt candlesByHour, the same map (BTC's candles as the context btc_lead_lag reads). Pinned equal by test.
function candlesByHour(candleHist) {
  const m = new Map();
  for (const c of candleHist || []) {
    if (!c || !Number.isFinite(c.c) || !(c.c > 0)) continue;
    m.set(hourBucket(c.t), c);
  }
  return m;
}

/** A coin set as the brain has it at `now`: candles and OKX open interest once their bar closed (t + 1h ≤ now), any other
 *  row once written (t ≤ now). */
export function seenAt(cs, now) {
  const out = { coin: cs.coin };
  for (const k of Object.keys(READ_SERIES)) {
    const rows = Array.isArray(cs[k]) ? cs[k] : [];
    out[k] = rows.filter((r) => r && Number.isFinite(Number(r.t)) && (k === "candleHist" || k === "okxOiHist" ? Number(r.t) + H <= now : Number(r.t) <= now));
  }
  return out;
}

/**
 * The read's live verdict per coin at `now`.
 * @param {string} read a BRAIN_READS name
 * @param {object[]} coinSets [{coin, oiHist, candleHist, cvdHist, smHist, basisHist, liqHist, spotCvdHist, okxOiHist}] (BTC among them for its context)
 * @returns {Record<string, {side: "LONG"|"SHORT"|null, t: number|null, reason: string}>} keyed by coin
 */
export function registeredReadLive(read, coinSets, now = Date.now(), p = READ_LIVE) {
  const gen = BRAIN_GENS[read];
  if (typeof gen !== "function") throw new Error(`${read} is not a registered read the brain runs`);
  const sets = (coinSets || []).filter((cs) => cs && cs.coin).map((cs) => seenAt(cs, now));
  const btc = sets.find((cs) => String(cs.coin).toUpperCase() === "BTC");
  const ctx = btc ? { btcCandles: candlesByHour(btc.candleHist) } : {};
  const out = {};
  if (GROUP_READS.includes(read)) {
    const have = BASKET_COINS.filter((c) => sets.some((cs) => String(cs.coin).toUpperCase() === c));
    // all 11 or none: a median of the coins that loaded isn't the scoreboard's median (a coin with no rows recorded
    // still counts as loaded: the scoreboard sees it empty too)
    if (have.length < BASKET_COINS.length) {
      const missing = BASKET_COINS.filter((c) => !have.includes(c));
      for (const cs of sets) out[cs.coin] = { side: null, t: null, reason: `11-coin basket not loaded (${missing.join(", ")} missing)` };
      return out;
    }
    if (XS_READS.includes(read)) ctx.xs = xsContext(sets).xs;
    else ctx.basket24 = basketContext(sets, RELATIVE_REVERSAL, { asOf: now }).basket24;
  }
  // basis_relative_fade: the nine basis coins' median basis. All nine or none (as the basket), and only CLOSED hours, for
  // the group AND the coin itself: a basis hour takes its LAST row, so an hour still open (before h + 30 min) could be
  // replaced by a later row and the scoreboard would grade a different value (basisRelativeFade.mjs BASIS_ROW_FINAL_MS).
  const basisRead = BASIS_GROUP_READS.includes(read);
  if (basisRead) {
    const have = BASIS_GROUP_COINS.filter((c) => sets.some((cs) => String(cs.coin).toUpperCase() === c));
    if (have.length < BASIS_GROUP_COINS.length) {
      const missing = BASIS_GROUP_COINS.filter((c) => !have.includes(c));
      for (const cs of sets) out[cs.coin] = { side: null, t: null, reason: `9-coin basis group not loaded (${missing.join(", ")} missing)` };
      return out;
    }
    ctx.basisGroup = basisGroupContext(sets, BASIS_RELATIVE_FADE, { asOf: now }).basisGroup;
  }
  for (const cs of sets) {
    const pmap = priceByHour(cs.oiHist);
    // the scoreboard skips a coin with no OI price spine (buildEvents), so the brain does too
    if (pmap.size < 2) { out[cs.coin] = { side: null, t: null, reason: "no OI history recorded" }; continue; }
    const lastCandle = cs.candleHist.length ? Math.max(...cs.candleHist.map((c) => Number(c.t))) + H : -Infinity;
    const lastOi = Math.max(...cs.oiHist.map((r) => Number(r.t)));
    const newest = Math.max(lastCandle, lastOi);
    if (now - newest > p.staleMs) { out[cs.coin] = { side: null, t: null, reason: `history stale (${Math.round((now - newest) / H)}h)` }; continue; }
    if (OKX_OI_READS.includes(read)) {
      const okx = okxOiByHour(cs.okxOiHist);
      if (!okx.size) { out[cs.coin] = { side: null, t: null, reason: "no OKX open interest recorded" }; continue; }
      const quiet = now - Math.max(...okx.keys()) * H;
      if (quiet > OKX_OI_QUIET_MS) { out[cs.coin] = { side: null, t: null, reason: `OKX open interest stopped (${Math.round(quiet / H)}h)` }; continue; }
    }
    const input = basisRead ? { ...cs, basisHist: finalBasisRows(cs.basisHist, now) } : cs;
    const fresh = (gen(input, pmap, ctx) || []).filter((e) => e && (e.side === "LONG" || e.side === "SHORT") && e.t <= now && now - e.t < p.maxAgeMs);
    if (!fresh.length) { out[cs.coin] = { side: null, t: null, reason: `no ${read} event this hour` }; continue; }
    const e = fresh.reduce((a, b) => (b.t >= a.t ? b : a)); // the newest
    out[cs.coin] = { side: e.side, t: e.t, reason: `${read} · ${LABEL[read] || read}` };
  }
  return out;
}
