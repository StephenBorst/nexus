// ── The five explorer reads, as borst defined them (2026-10-16) ─────────────────────────────
// docs/research/explorers-prereg.md (registered 2026-10-16; events count from 2026-10-17T00:00Z).
// The scoreboard grades them (axisbt AXES) once registered; before registration the only thing
// allowed to run a generator is the COUNT-ONLY power check (tools/explorers/powerCheck.mjs).
// A changed rule = a new name and a new registration; these bodies are frozen.
//
// Every generator: (cs, pmap, ctx) → [{ t, side }], the scoreboard's generator shape.
//   - decides on data up to and including the deciding bar, never after (no lookahead);
//   - candle reads stamp the event at the deciding bar's CLOSE (candle t = bar open, + 1h);
//   - oi:hist reads stamp it at the row's own time.
// Inputs: cs.oiHist [{t, price, oi, funding}] (hourly, brain) · cs.candleHist [{t,o,h,l,c,v}] (hourly).
import { READ_COINS } from "../../app/lib/readCoins.mjs";
import { hourBucket, liqFlushEventsFromHist } from "../../app/lib/basisStack.mjs";
import { CONSENSUS_RATIO } from "../../app/lib/smartConsensus.mjs";
import { levelReclaimEvents } from "../../app/lib/levelReclaim.mjs";
// The Batch 8 gate reads the regime through regime.mjs / closeWrapVol.mjs (regimeAt, volAtFrom), the same helpers the
// diagnostic and the close wrap use. Only ever called inside a generator, never at module top level, so the
// regime → explorerReads import (hourMap, trend4hByHour) stays a deferred-use cycle.
import { regimeInputs, regimeAt } from "./regime.mjs";
import { volAtFrom } from "./closeWrapVol.mjs";
import { relativeReversalEvents } from "./relativeReversal.mjs";
import { basisRelativeFadeEvents } from "./basisRelativeFade.mjs";
import { rangeZFadeEvents } from "./rangeZFade.mjs";
import { xsRegimeMomoEvents } from "./xsRegimeMomo.mjs"; // it reads hourMap + trend4hByHour from here, inside functions only
import { oiFlushSnapEvents } from "./oiFlushSnap.mjs";
import { quantileFloor } from "../../app/lib/orderStat.mjs";
import { h4Atr14FracAt } from "../../app/lib/atr.mjs";
import { TREND_READS, barsOf, slowTrendEvents } from "../../app/lib/slowTrend.mjs";

const H = 3600000;
const DAY_H = 24;
const MONTH_H = 30 * 24;

// last row per hour wins (the grader's same-hour semantics)
function byHour(rows, ok) {
  const m = new Map();
  for (const r of [...(rows || [])].sort((a, b) => Number(a.t) - Number(b.t))) if (r && ok(r)) m.set(hourBucket(r.t), r);
  return m;
}
const candleMap = (candleHist) => byHour(candleHist, (c) => [c.o, c.h, c.l, c.c].every(Number.isFinite) && c.c > 0);
const oiMap = (oiHist) => byHour(oiHist, (p) => Number.isFinite(p.price) && p.price > 0);

// q-th quantile of a numeric array (floor index), as the basis read does. The value a sorted copy holds at that index,
// picked by order statistic (app/lib/orderStat.mjs, 2026-12-18, scoreboard CPU; the old sort is pinned equal there).
// Every caller passes finite numbers and only compares the result.
function quantile(arr, q) { return quantileFloor(arr, q); }
function median(arr) { return quantile(arr, 0.5); }
// Percentile rank of x among arr, ties counted half (mid-rank): 0 = below everything, 1 = above.
// "In the bottom 20%" = rank ≤ 0.2; "≥ the 90th percentile" = rank ≥ 0.9. A flat history (every value
// equal) ranks 0.5, so it is neither compressed nor extreme.
function pctRank(arr, x) {
  if (!arr.length) return null;
  let below = 0, equal = 0;
  for (const v of arr) { if (v < x) below++; else if (v === x) equal++; }
  return (below + equal / 2) / arr.length;
}

// ── 1 · oi_div_reversal ─────────────────────────────────────────────────────────────────────
// Moved UNCHANGED to app/lib/oiDivReversal.mjs (2026-11-13), the one copy the brain's live gate and
// this grader share; re-exported here so every existing import keeps working.
export { OI_DIV, oiDivReversalEvents } from "../../app/lib/oiDivReversal.mjs";
import { oiDivReversalEvents, oiDivReversal4hEvents } from "../../app/lib/oiDivReversal.mjs";

// ── 2 · vol_breakout — DROPPED for v1 (borst, 2026-10-16) ────────────────────────────────────
// Its power check counted 33 events in 60 days on the main card, a third of the bar. A looser
// version would be a new definition and a new registration; the frozen v1 is in git history.

// ── 3 · session_momentum ────────────────────────────────────────────────────────────────────
// NY open drive: the move from the 13:00 UTC open to the 15:00 UTC close (the 13:00 and 14:00
// bars). If |move| is larger than the median |move| of the SAME 13:00→15:00 window over the prior
// 30 days (borst, 2026-10-16: the NY open compared with itself, not with every 2h), take its
// direction at the 15:00 close. One event per coin per day.
export const SESSION = Object.freeze({ openUtcH: 13, spanH: 2, lookbackDays: 30, minDays: 20 });
export function sessionMomentumEvents(cs, _pmap, _ctx, p = SESSION) {
  const cbh = candleMap(cs.candleHist);
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const moveAt = (h0) => { const a = cbh.get(h0), b = cbh.get(h0 + p.spanH - 1); return a && b && a.o > 0 ? b.c / a.o - 1 : null; };
  const ev = [];
  for (const h of hours) {
    if (new Date(Number(cbh.get(h).t)).getUTCHours() !== p.openUtcH) continue;
    const mv = moveAt(h);
    if (mv == null || mv === 0) continue;
    const prior = [];
    for (let d = 1; d <= p.lookbackDays; d++) { const x = moveAt(h - d * DAY_H); if (x != null) prior.push(Math.abs(x)); }
    if (prior.length < p.minDays) continue;
    if (!(Math.abs(mv) > median(prior))) continue;
    ev.push({ t: Number(cbh.get(h + p.spanH - 1).t) + H, side: mv > 0 ? "LONG" : "SHORT" });
  }
  return ev;
}

// ── 4 · level_reclaim ───────────────────────────────────────────────────────────────────────
// Moved UNCHANGED to app/lib/levelReclaim.mjs (2026-11-04) so the grader and the brain's staged live
// gate call one function; re-exported here so every grader import stays as it was.
export { LEVEL, levelReclaimEvents } from "../../app/lib/levelReclaim.mjs";

// ── 5 · confluence_follow ───────────────────────────────────────────────────────────────────
// The brain's CONFLUENCE rule at its default thresholds (nexus-agent-brain/logic.mjs deriveSignal:
// fundingThreshold 0.01% → 0.0001, oiChangeThreshold 0), traded the OTHER way. Price and OI change
// are measured row over row on oi:hist (hourly; the brain itself compares with a ~5-min-old
// snapshot, which is not recorded). Cooldown 24h per coin (borst, 2026-10-16): without it one
// funding episode fires every hour and the grader would count it as dozens of independent events.
export const CONFLUENCE = Object.freeze({ fundingThreshold: 0.0001, maxGapH: 2, cooldownH: 24 });
export function confluenceFollowEvents(cs, _pmap, _ctx, p = CONFLUENCE) {
  const rows = [...(cs.oiHist || [])].filter((r) => r && Number.isFinite(r.price) && r.price > 0).sort((a, b) => a.t - b.t);
  const ev = [];
  let last = -Infinity;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i], b = rows[i - 1];
    if ((a.t - b.t) / H > p.maxGapH) continue; // a gap is not "the previous snapshot"
    const f = Number(a.funding);
    const fSig = f >= p.fundingThreshold ? "SHORT" : f <= -p.fundingThreshold ? "LONG" : null;
    if (!fSig) continue;
    const dp = a.price - b.price, doi = Number(a.oi) - Number(b.oi);
    if (!Number.isFinite(doi) || doi === 0 || dp === 0) continue;
    // the brain's OI rule, case for case
    const oiSig = dp > 0 && doi < 0 ? "SHORT" : dp < 0 && doi > 0 ? "LONG" : dp > 0 && doi > 0 ? "LONG" : "SHORT";
    if (oiSig !== fSig) continue;
    const h = hourBucket(a.t);
    if (p.cooldownH > 0 && h - last < p.cooldownH) continue;
    ev.push({ t: a.t, side: fSig === "LONG" ? "SHORT" : "LONG" }); // follow = the other way
    last = h;
  }
  return ev;
}

// ── 6 · oi_div_reversal_4h — registered 2026-10-27, counts from 2026-10-28T00:00Z ──────────────
// docs/research/oi-div-reversal-4h-prereg.md. Moved UNCHANGED to app/lib/oiDivReversal.mjs (2026-11-13)
// with the 24h rule it runs through; re-exported here.
export { OI_DIV_4H, oiDivReversal4hEvents } from "../../app/lib/oiDivReversal.mjs";

// ── 7 · oi_coil_break — registered 2026-10-27, counts from 2026-10-28T00:00Z ─────────────────────────────────────────────────────────────────────────
// Positions build while price goes nowhere, then price leaves the range: follow the break.
// Coil (decided at hour h, from oi:hist): OI rose at least `oiBuild` over the prior 24h AND |24h
// return| is at or below the 30th percentile of |24h return| over the prior 30 days.
// Break: within `breakWithinH` hours after the coil hour, the first hourly candle that CLOSES above
// the high (→ LONG) or below the low (→ SHORT) of the 24 candles ending at the coil hour.
// One event per coil; cooldown 24h per coin. Not vol_breakout (dropped): that needed an ATR squeeze
// and fired a third as often as the bar; this one asks for OI building into a flat tape.
// docs/research/oi-coil-break-prereg.md. Moved from explorerDraftsB.mjs; borst signed OI +3%.
export const OI_COIL = Object.freeze({ windowH: 24, lookbackH: MONTH_H, flatPct: 0.3, oiBuild: 0.03, breakWithinH: 12, cooldownH: 24, minHistory: MONTH_H / 2 });
export function oiCoilBreakEvents(cs, _pmap, _ctx, p = OI_COIL) {
  const m = oiMap(cs.oiHist), cbh = candleMap(cs.candleHist);
  const hours = [...m.keys()].sort((a, b) => a - b);
  const ret = new Map();
  for (const h of hours) {
    const a = m.get(h), b = m.get(h - p.windowH);
    if (!b || !(b.price > 0)) continue;
    const oiCh = Number(a.oi) > 0 && Number(b.oi) > 0 ? Number(a.oi) / Number(b.oi) - 1 : null;
    ret.set(h, { r: a.price / b.price - 1, oiCh });
  }
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    const x = ret.get(h);
    if (!x || x.oiCh == null || h - last < p.cooldownH) continue;
    if (!(x.oiCh >= p.oiBuild)) continue;
    const prior = [];
    for (let k = h - p.lookbackH; k < h; k++) { const y = ret.get(k); if (y) prior.push(Math.abs(y.r)); }
    if (prior.length < p.minHistory) continue;
    if (!(pctRank(prior, Math.abs(x.r)) <= p.flatPct)) continue;
    // the coil's range: the 24 candles ending at the coil hour (all must exist)
    let hi = -Infinity, lo = Infinity, full = true;
    for (let k = h - p.windowH + 1; k <= h; k++) { const c = cbh.get(k); if (!c) { full = false; break; } hi = Math.max(hi, c.h); lo = Math.min(lo, c.l); }
    if (!full) continue;
    for (let k = h + 1; k <= h + p.breakWithinH; k++) {
      const c = cbh.get(k);
      if (!c) continue;
      const side = c.c > hi ? "LONG" : c.c < lo ? "SHORT" : null;
      if (side) { ev.push({ t: Number(c.t) + 3600000, side }); last = k; break; }
    }
  }
  return ev;
}

// ── oi_coil_break_v2 — docs/research/oi-coil-break-v2-prereg.md ────────────────────────────────────────────────────
// oi_coil_break's coil, break, stamp and 24h cooldown, unchanged, with ONE change: coils are taken in the order they
// BREAK, not the order they formed. v1 walks the coil hours in order and lets a coil whose break comes later claim the
// 24h cooldown first, so once the later hours are recorded an earlier coil's late break can delete an event a later coil
// already fired: the live brain (which only has the hours up to now) traded it, the grader drops it (found 2026-12-12 on
// the house run's parity: AVAX 11-30 23:00, DOGE 12-06 10:00). Here a break is decided only by the breaks before it, so
// the events up to any hour are the same whether or not later hours exist (prefix-stable, pinned by test).
// Each coil yields at most one candidate: its FIRST closing break within `breakWithinH`, exactly as v1 finds it. Then,
// in break order (ties: the earlier coil), a candidate is taken when its coil hour is at least `cooldownH` after the last
// TAKEN break, the cooldown v1 measures (`h - last`, last = the break candle's hour).
export const OI_COIL_V2 = OI_COIL;
export function oiCoilBreakV2Events(cs, _pmap, _ctx, p = OI_COIL_V2) {
  const m = oiMap(cs.oiHist), cbh = candleMap(cs.candleHist);
  const hours = [...m.keys()].sort((a, b) => a - b);
  const ret = new Map();
  for (const h of hours) {
    const a = m.get(h), b = m.get(h - p.windowH);
    if (!b || !(b.price > 0)) continue;
    const oiCh = Number(a.oi) > 0 && Number(b.oi) > 0 ? Number(a.oi) / Number(b.oi) - 1 : null;
    ret.set(h, { r: a.price / b.price - 1, oiCh });
  }
  const cand = []; // { h: coil hour, k: break candle hour, t, side }
  for (const h of hours) {
    const x = ret.get(h);
    if (!x || x.oiCh == null || !(x.oiCh >= p.oiBuild)) continue;
    const prior = [];
    for (let k = h - p.lookbackH; k < h; k++) { const y = ret.get(k); if (y) prior.push(Math.abs(y.r)); }
    if (prior.length < p.minHistory) continue;
    if (!(pctRank(prior, Math.abs(x.r)) <= p.flatPct)) continue;
    let hi = -Infinity, lo = Infinity, full = true;
    for (let k = h - p.windowH + 1; k <= h; k++) { const c = cbh.get(k); if (!c) { full = false; break; } hi = Math.max(hi, c.h); lo = Math.min(lo, c.l); }
    if (!full) continue;
    for (let k = h + 1; k <= h + p.breakWithinH; k++) {
      const c = cbh.get(k);
      if (!c) continue;
      const side = c.c > hi ? "LONG" : c.c < lo ? "SHORT" : null;
      if (side) { cand.push({ h, k, t: Number(c.t) + 3600000, side }); break; }
    }
  }
  cand.sort((a, b) => a.k - b.k || a.h - b.h);
  const ev = [];
  let last = -Infinity;
  for (const c of cand) {
    if (c.h - last < p.cooldownH) continue;
    ev.push({ t: c.t, side: c.side });
    last = c.k;
  }
  return ev;
}

// ── oi_coil_break_okx — docs/research/batch13-oi-coil-break-okx-prereg.md, counts from 2026-12-23T00:00Z ──────────────
// oi_coil_break_v2's exact rule with ONE thing swapped, whose open interest decides that positions built up: OKX's USDT
// perp instead of Orderly's own book. Moved unchanged from explorerDrafts13.mjs. One idea with v1 and v2, never a second.
// Inputs: cs.oiHist (its PRICE only), cs.candleHist, and cs.okxOiHist = the OKX recorder's rows { t, coin, usd, late? }.
//  - `t` is the bar's OPEN: the value belongs to t + 1h, the moment it is final. Read at t it would be a look-ahead.
//  - `coin`, never `usd`: open interest in dollars rises when the price does, with nobody opening anything.
//  - `late` = the recorder got the row more than OKX_OI_LATE_MS after the bar closed (a refused call, refilled later). The
//    brain didn't have it in time, so the grader doesn't get it either: read as missing. The recorder stamps it for bars
//    closing from its first run with the rule (its `lateSince`), before this read's counted start.
export const OI_COIL_OKX = OI_COIL_V2; // the same frozen object: no setting of its own
// The earliest break stamp after a coil at hour h is h + 2h, so a value in hand by then was always in time.
export const OKX_OI_LATE_MS = 2 * 3600000;
/** The reads that need OKX's open interest (cs.okxOiHist): the brain names a missing or stopped series for them. */
export const OKX_OI_READS = Object.freeze(["oi_coil_break_okx", "oi_flush_snap"]);

/** hour (when the value is final) → OKX open interest in coins. Late and malformed rows are left out, never read as 0. */
export function okxOiByHour(rows) {
  const m = new Map();
  for (const r of rows || []) if (r && !r.late && Number.isFinite(r.t) && r.coin > 0) m.set(hourBucket(r.t + 3600000), r.coin);
  return m;
}

/** oi_coil_break_v2's own body on the coin's own prices and candles, with OKX's open interest in place of Orderly's. */
export function oiCoilBreakOkxEvents(cs, pmap, ctx, p = OI_COIL_OKX) {
  const okx = okxOiByHour(cs?.okxOiHist);
  if (!okx.size) return [];
  return oiCoilBreakV2Events({ ...cs, oiHist: (cs.oiHist || []).map((r) => ({ ...r, oi: okx.get(hourBucket(r.t)) ?? null })) }, pmap, ctx, p);
}

// ── 8 · session_fade — registered 2026-11-06, counts from 2026-11-08T00:00Z ───────────────────────
// docs/research/session-fade-prereg.md. session_momentum's exact event (the NY open drive, 13:00→15:00 UTC,
// bigger than its own 30-day median), traded the OTHER way. Not a licence from session_momentum's grade:
// an inverted rule is a new read, so it is registered and counted only from its own date. One code path
// with session_momentum (only the side differs), so the two can't drift apart.
export function sessionFadeEvents(cs, pmap, ctx, p = SESSION) {
  return sessionMomentumEvents(cs, pmap, ctx, p).map((e) => ({ t: e.t, side: e.side === "LONG" ? "SHORT" : "LONG" }));
}

// ── 9 · level_reclaim_tight — registered 2026-11-06, counts from 2026-11-08T00:00Z ─────────────────
// docs/research/level-reclaim-tight-prereg.md. level_reclaim's exact event, taken only when the coin is
// quiet for itself: its H4 ATR-14 (as a fraction of price, the graded stop's own ruler) at the last
// CLOSED bar before the event ranks at or below the median of the same measure over the prior 30 days
// (sampled every 6h, mid-rank, ≥ 60 samples). Coin-relative on purpose, so the holdout's wider coins can
// fire and replicate it. Why: level-reclaim-exit-gap.md found the read's losses in its widest stops.
// The ruler at an hour = h4Atr14FracAt (app/lib/atr.mjs): h4Atr14Frac over hours hour−80 … hour of the coin's candles,
// as level_reclaim_tight has always called it. Each hour once per call (atrMemo). Its private copy, h4AtrAtHour, was
// retired 2026-12-19 once the shared ruler got its in-order pass (#781): same events, test-pinned in explorerReads.test.mjs.
function atrMemo(cbh) {
  const memo = new Map();
  return (hour) => {
    let v = memo.get(hour);
    if (v === undefined) { v = h4Atr14FracAt(cbh, hour); memo.set(hour, v); }
    return v;
  };
}

export const LEVEL_TIGHT = Object.freeze({ maxRank: 0.5, lookbackH: MONTH_H, stepH: 6, minSamples: 60 });
export function levelReclaimTightEvents(cs, pmap, ctx, p = LEVEL_TIGHT) {
  const evs = levelReclaimEvents(cs, pmap, ctx);
  if (!evs.length) return [];
  const cbh = candleMap(cs.candleHist);
  // The measure at an hour is a pure function of that coin's candles: each hour once per call.
  const atrAt = atrMemo(cbh);
  const out = [];
  for (const e of evs) {
    const h = hourBucket(e.t) - 1; // the reclaim bar (closed at e.t): nothing after it is read
    const now = atrAt(h);
    if (!(now > 0)) continue;
    const prior = [];
    for (let k = h - p.stepH; k >= h - p.lookbackH; k -= p.stepH) { const x = atrAt(k); if (x > 0) prior.push(x); }
    if (prior.length < p.minSamples) continue;
    if (pctRank(prior, now) <= p.maxRank) out.push({ t: e.t, side: e.side });
  }
  return out;
}

// ── quiet_reclaim — 2026-12-23 (docs/research/quiet-reclaim.md): level_reclaim_tight's own events, unchanged, on BTC, ETH and
// SOL only. The body calls the parent, so the rule can't drift from it; the coin list lives in app/lib/readCoins.mjs.
export function quietReclaimEvents(cs, pmap, ctx) {
  return READ_COINS.quiet_reclaim.includes(String(cs?.coin).toUpperCase()) ? levelReclaimTightEvents(cs, pmap, ctx) : [];
}

// ── quiet_runner_btc / _eth / _sol — 2027-01-01 (docs/research/quiet-runner.md): quiet_reclaim's own events, one coin each. Only
// the exit is new (readExit.mjs). The body calls the parent, so the rule can't drift from it.
const quietRunner = (read) => (cs, pmap, ctx) => (READ_COINS[read].includes(String(cs?.coin).toUpperCase()) ? quietReclaimEvents(cs, pmap, ctx) : []);
export const quietRunnerBtcEvents = quietRunner("quiet_runner_btc");
export const quietRunnerEthEvents = quietRunner("quiet_runner_eth");
export const quietRunnerSolEvents = quietRunner("quiet_runner_sol");

// ── slow_trend_btc / _eth / _sol — 2027-01-01 (docs/research/slow-trend.md): the daily trend, held a week at a time. The whole rule
// is app/lib/slowTrend.mjs; this only hands it the coin's own recorded hours and the scoreboard's own entry price.
const slowTrend = (read) => (cs, pmap) => (String(cs?.coin).toUpperCase() === TREND_READS[read] ? slowTrendEvents(TREND_READS[read], barsOf(cs.candleHist), (h) => pmap?.get(h)) : []);
export const slowTrendBtcEvents = slowTrend("slow_trend_btc");
export const slowTrendEthEvents = slowTrend("slow_trend_eth");
export const slowTrendSolEvents = slowTrend("slow_trend_sol");

// ── 10 · spot_absorb — registered 2026-11-06, counts from 2026-11-20T00:00Z ─────────────────────────
// docs/research/spot-absorb-prereg.md (from spot-perp-cvd-draft.md). A move led by the PERP book while the
// SPOT book trades the other way, with open interest flat: spot is absorbing it, so follow spot.
// Decided at hour h from the last 4 hours (h−3 … h) of both CVD series (cvd:hist = perp, spotcvd:hist =
// spot, both OKX, the same fold) and the oi:hist price spine:
//   imbalance = Σ(buy − sell) / Σ(buy + sell) over the window, per book (≥ 3 of the 4 hours present in each);
//   4h return and 4h OI change on oi:hist (rows at h and h − 4);
//   LONG:  price down over 4h, perp imbalance in the bottom 20% of its own prior 14 days (mid-rank, ≥ 120
//          hourly values), spot imbalance > 0, |4h OI change| ≤ 1%.
//   SHORT: the mirror (price up, perp imbalance in the top 20%, spot imbalance < 0, OI flat).
// Stamped at the oi:hist row at h. Cooldown 12h per coin. Thresholds fixed before any spot data was graded.
// Measurement limit (spot-perp-cvd-draft.md): each CVD row is the last ≤100 taker trades in the hour, a
// sample, not the hour's total. Spot and perp are sampled the same way, so the two are comparable.
export const SPOT_ABSORB = Object.freeze({ windowH: 4, minRows: 3, lookbackH: 14 * DAY_H, minHistory: 120, pct: 0.2, oiFlat: 0.01, cooldownH: 12 });
export function spotAbsorbEvents(cs, _pmap, _ctx, p = SPOT_ABSORB) {
  const flowMap = (rows) => byHour(rows, (r) => Number.isFinite(Number(r.buy)) && Number.isFinite(Number(r.sell)));
  const perp = flowMap(cs.cvdHist), spot = flowMap(cs.spotCvdHist), m = oiMap(cs.oiHist);
  if (!perp.size || !spot.size || !m.size) return [];
  const imb = (map, h) => {
    let b = 0, s = 0, n = 0;
    for (let k = h - p.windowH + 1; k <= h; k++) { const r = map.get(k); if (!r) continue; b += Number(r.buy); s += Number(r.sell); n++; }
    return n >= p.minRows && b + s > 0 ? (b - s) / (b + s) : null;
  };
  const hours = [...m.keys()].sort((a, b) => a - b);
  const perpImb = new Map();
  for (const h of [...perp.keys()]) { const x = imb(perp, h); if (x != null) perpImb.set(h, x); }
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < p.cooldownH) continue;
    const a = m.get(h), b = m.get(h - p.windowH);
    if (!b || !(b.price > 0) || !(Number(a.oi) > 0) || !(Number(b.oi) > 0)) continue;
    const ret = a.price / b.price - 1, oiCh = Number(a.oi) / Number(b.oi) - 1;
    if (ret === 0 || !(Math.abs(oiCh) <= p.oiFlat)) continue;
    const pi = perpImb.get(h), si = imb(spot, h);
    if (pi == null || si == null) continue;
    const prior = [];
    for (let k = h - p.lookbackH; k < h; k++) { const x = perpImb.get(k); if (x != null) prior.push(x); }
    if (prior.length < p.minHistory) continue;
    const rank = pctRank(prior, pi);
    const side = ret < 0 && rank <= p.pct && si > 0 ? "LONG" : ret > 0 && rank >= 1 - p.pct && si < 0 ? "SHORT" : null;
    if (!side) continue;
    ev.push({ t: a.t, side });
    last = h;
  }
  return ev;
}

// ── 11 · btc_lead_lag — registered 2026-11-07, counts from 2026-11-08T00:00Z ────────────────────────
// docs/research/btc-lead-lag-prereg.md (batch 4, explorer-drafts-4.md; borst: "register lead-lag at p90 /
// 0.75"). BTC makes an outsized 1h move (|1h return| ≥ the 90th percentile of its own prior 30 days, ≥ 360
// hours); an alt that moved less than 0.75 of BTC's move in BTC's direction that same hour (or the other way)
// is lagging. Follow BTC on the alt at that bar's close. Alts only (BTC never fires). Cooldown 12h per coin.
// Reads ctx.btcCandles (axisbt passes BTC's hour → candle map; on the holdout line BTC rides along as
// context only, never graded). The body moved unchanged from explorerDrafts4.mjs.
export const LEAD_LAG = Object.freeze({ pct: 0.9, lookbackH: MONTH_H, minHistory: 360, lagFrac: 0.75, cooldownH: 12 });
// Performance (2026-11-08, events unchanged): whether BTC's hour is an impulse doesn't depend on the alt, so it is
// decided ONCE per BTC series and params (memoised on the ctx map) instead of once per alt per hour. Same rule, same
// checks, same order of outcomes: explorerReads.test.mjs compares it with the registered body event by event.
const impulseMemo = new WeakMap(); // btc candle map → Map(paramsKey → Map(hour → BTC 1h return, impulse hours only))
function btcImpulses(btc, p) {
  const key = `${p.pct}|${p.lookbackH}|${p.minHistory}`;
  let byParams = impulseMemo.get(btc);
  if (!byParams) { byParams = new Map(); impulseMemo.set(btc, byParams); }
  if (byParams.has(key)) return byParams.get(key);
  const btcRet = new Map();
  for (const h of btc.keys()) { const a = btc.get(h), b = btc.get(h - 1); if (b && b.c > 0 && a.c > 0) btcRet.set(h, a.c / b.c - 1); }
  const rh = [...btcRet.keys()].sort((a, b) => a - b);
  const absv = rh.map((h) => Math.abs(btcRet.get(h)));
  const out = new Map();
  let lo = 0;
  for (let i = 0; i < rh.length; i++) {
    const h = rh[i], r = btcRet.get(h);
    while (lo < i && rh[lo] < h - p.lookbackH) lo++;
    if (r === 0 || i - lo < p.minHistory) continue; // the prior window = rh[lo..i) (every return in [h − lookback, h))
    const x = Math.abs(r);
    let below = 0, equal = 0;
    for (let k = lo; k < i; k++) { const v = absv[k]; if (v < x) below++; else if (v === x) equal++; }
    if ((below + equal / 2) / (i - lo) >= p.pct) out.set(h, r);
  }
  byParams.set(key, out);
  return out;
}
export function btcLeadLagEvents(cs, _pmap, ctx = {}, p = LEAD_LAG) {
  if (String(cs.coin || "").toUpperCase() === "BTC") return [];
  const btc = ctx && ctx.btcCandles instanceof Map ? ctx.btcCandles : null;
  if (!btc || !btc.size) return [];
  const cbh = candleMap(cs.candleHist);
  const impulses = btcImpulses(btc, p);
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < p.cooldownH) continue;
    const r = impulses.get(h);
    if (r == null) continue;
    const a = cbh.get(h), b = cbh.get(h - 1);
    if (!b) continue;
    const alt = a.c / b.c - 1;
    if (!(Math.sign(r) * alt < p.lagFrac * Math.abs(r))) continue;
    ev.push({ t: Number(a.t) + H, side: r > 0 ? "LONG" : "SHORT" });
    last = h;
  }
  return ev;
}

// ── 12 · funding_basis_split — registered 2026-11-07, counts from 2026-11-08T00:00Z ──────────────────
// docs/research/funding-basis-split-prereg.md (batch 4 D, explorer-drafts-4.md; borst: "register
// funding-basis at the drafted setting"). The two leverage prices disagree. At an oi:hist row (hour h) with a
// basis:hist row in the same hour: funding ranks ≥ 80th percentile of the coin's prior 30 days (longs paying)
// AND the spot-perp basis is at or below its own prior-30-day median → SHORT; the mirror (funding ≤ 20th,
// basis ≥ median) → LONG. Each series needs ≥ 360 prior hours. Cooldown 24h per coin. Body moved unchanged
// from explorerDrafts4.mjs (drafted 2026-10-27 as batch 2's D, before any count).
export const SPLIT = Object.freeze({ lookbackH: MONTH_H, minHistory: 360, hi: 0.8, lo: 0.2, cooldownH: 24 });
// Performance (2026-11-08, events unchanged): the two 30-day windows slide with the hour instead of being re-scanned
// from the start of the series, and the basis median is taken only when funding is at an extreme (the only case it
// can change the answer). explorerReads.test.mjs compares it with the registered body event by event.
export function fundingBasisSplitEvents(cs, _pmap, _ctx, p = SPLIT) {
  const m = byHour(cs.oiHist, (r) => Number.isFinite(Number(r.funding)) && Number(r.price) > 0);
  const bm = byHour(cs.basisHist, (r) => Number.isFinite(Number(r.basisPct)));
  if (!m.size || !bm.size) return [];
  const hours = [...m.keys()].sort((a, b) => a - b);
  const bHours = [...bm.keys()].sort((a, b) => a - b);
  const fVals = hours.map((k) => Number(m.get(k).funding));
  const bVals = bHours.map((k) => Number(bm.get(k).basisPct));
  // [lo, hi) of a sorted hour list = the hours in [h − lookback, h); h only grows, so the pointers only move forward
  const slider = (list) => { let lo = 0, hi = 0; return (h) => { while (hi < list.length && list[hi] < h) hi++; while (lo < hi && list[lo] < h - p.lookbackH) lo++; return [lo, hi]; }; };
  const fWin = slider(hours), bWin = slider(bHours);
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < p.cooldownH) continue;
    const b = bm.get(h);
    if (!b) continue;
    const [flo, fhi] = fWin(h), [blo, bhi] = bWin(h);
    if (fhi - flo < p.minHistory || bhi - blo < p.minHistory) continue;
    const x = Number(m.get(h).funding);
    let below = 0, equal = 0;
    for (let k = flo; k < fhi; k++) { const v = fVals[k]; if (v < x) below++; else if (v === x) equal++; }
    const fr = (below + equal / 2) / (fhi - flo);
    if (!(fr >= p.hi || fr <= p.lo)) continue;
    const bmed = median(bVals.slice(blo, bhi)), bx = Number(b.basisPct);
    const side = fr >= p.hi && bx <= bmed ? "SHORT" : fr <= p.lo && bx >= bmed ? "LONG" : null;
    if (!side) continue;
    ev.push({ t: m.get(h).t, side });
    last = h;
  }
  return ev;
}

// ── 13 · smart_consensus_2x — registered 2026-11-14, counts from 2026-11-15T00:00Z ──────────────────
// docs/research/lens-reads-prereg.md (A; borst signed in session 2026-11-14). The market drawer's smart-money
// lens at its exact rule. At a recorded sm:hist row {t, side, long, short} (hour h): the leading side has at
// least 2 traders, more than the other side, and at least CONSENSUS_RATIO (2×) the other → follow that side,
// stamped at the row. Rows without both counts can't fire. Cooldown 24h per coin. Last row in an hour wins.
export const CONSENSUS_2X = Object.freeze({ minLead: 2, ratio: CONSENSUS_RATIO, cooldownH: 24 });
export function smartConsensus2xEvents(cs, _pmap, _ctx, p = CONSENSUS_2X) {
  const m = byHour(cs.smHist, (r) => Number.isFinite(Number(r.long)) && Number.isFinite(Number(r.short)) && r.long !== null && r.short !== null);
  const ev = [];
  let last = -Infinity;
  for (const h of [...m.keys()].sort((a, b) => a - b)) {
    if (h - last < p.cooldownH) continue;
    const r = m.get(h);
    const L = Number(r.long), S = Number(r.short);
    const lead = Math.max(L, S), other = Math.min(L, S);
    if (!(lead >= p.minLead && lead > other && lead >= p.ratio * other)) continue;
    ev.push({ t: r.t, side: L > S ? "LONG" : "SHORT" });
    last = h;
  }
  return ev;
}

// The four registered 2026-10-16 (docs/research/explorers-prereg.md), batch 2 (2026-10-27), batch 3
// (2026-11-06) and batch 4 (2026-11-07). Labels are the scoreboard's.
// ── 14 · shelf_breakdown_short + 15 · bb_rsi_momentum — registered 2026-11-16, count from 2026-11-17T00:00Z ──────
// docs/research/scanner-reads-prereg.md (borst: "sign both"). The two Bankr scanners' entry rules, moved UNCHANGED
// from the batch-5 drafts file. Input: cs.candleHist only; every window walks a fixed number of bars per hour.
/** The coin's hourly bars as a hour-index map (last row per hour wins), finite OHLC, close > 0. */
export function hourMap(candleHist) {
  const m = new Map();
  for (const c of [...(candleHist || [])].sort((a, b) => Number(a.t) - Number(b.t))) {
    if (!c || ![c.o, c.h, c.l, c.c].every((x) => Number.isFinite(Number(x))) || !(Number(c.c) > 0)) continue;
    m.set(Math.floor(Number(c.t) / H), { o: +c.o, h: +c.h, l: +c.l, c: +c.c, v: Number(c.v) });
  }
  return m;
}

/**
 * The 4h trend each hourly bar can see at its close: the last COMPLETE UTC 4h bar (all four hours present) closed at
 * or before that close, its close vs the EMA-20 of complete 4h closes (seeded with the first 20 closes' average).
 * "UP" above, "DOWN" below, null before 20 complete 4h bars or on an exact tie. Returns hour → trend.
 */
export function trend4hByHour(hm) {
  const hours = [...hm.keys()].sort((a, b) => a - b);
  const out = new Map();
  let ema = null, seed = [], trend = null;
  const alpha = 2 / 21;
  for (const hr of hours) {
    if (hr % 4 === 3) {                               // this bar closes a UTC 4h window
      const w = [hr - 3, hr - 2, hr - 1, hr].map((k) => hm.get(k));
      if (w.every(Boolean)) {
        const close = w[3].c;
        if (ema == null) { seed.push(close); if (seed.length === 20) ema = seed.reduce((s, x) => s + x, 0) / 20; }
        else ema = ema + alpha * (close - ema);
        trend = ema == null ? null : close > ema ? "UP" : close < ema ? "DOWN" : null;
      }
    }
    out.set(hr, trend);
  }
  return out;
}

// ── A · shelf_breakdown_short (the breakout scanner) ─────────────────────────────────────────────
export const SHELF = Object.freeze({
  lookback: 24,        // the shelf = the lowest low of the prior 24 1h bars (all present)
  untouchedH: 12,      // ...set at least 12 bars before the deciding bar (nothing since traded down to it)
  volBars: 20, volMult: 1.5,   // the deciding bar's volume ≥ 1.5× the average of the prior 20 bars
  sessionFromUtc: 7, sessionToUtc: 21,  // the deciding bar OPENS 07:00–20:00 UTC, Monday–Friday
  cooldownH: 12,
});

/** A 1h close below a 24h shelf untouched for 12h, on 1.5× volume, in session, with the 4h trend down → SHORT. */
export function shelfBreakdownShortEvents(cs, _pmap, _ctx, p = SHELF) {
  const hm = hourMap(cs.candleHist);
  const trend = trend4hByHour(hm);
  const ev = [];
  let last = -Infinity;
  for (const hr of [...hm.keys()].sort((a, b) => a - b)) {
    if (hr - last < p.cooldownH) continue;
    const d = new Date(hr * H), dow = d.getUTCDay(), hh = d.getUTCHours();
    if (dow === 0 || dow === 6 || hh < p.sessionFromUtc || hh >= p.sessionToUtc) continue;
    if (trend.get(hr) !== "DOWN") continue;
    const bar = hm.get(hr);
    let shelf = Infinity, shelfAt = -1, full = true;
    for (let k = hr - p.lookback; k < hr; k++) {
      const b = hm.get(k);
      if (!b) { full = false; break; }
      if (b.l <= shelf) { shelf = b.l; shelfAt = k; }   // ties: the most recent touch counts
    }
    if (!full || !(shelfAt <= hr - p.untouchedH - 1)) continue;
    if (!(bar.c < shelf)) continue;
    let vs = 0, vn = 0;
    for (let k = hr - p.volBars; k < hr; k++) { const v = hm.get(k)?.v; if (Number.isFinite(v)) { vs += v; vn++; } }
    if (vn < p.volBars || !(vs > 0) || !Number.isFinite(bar.v) || !(bar.v >= p.volMult * (vs / vn))) continue;
    ev.push({ t: (hr + 1) * H, side: "SHORT" });
    last = hr;
  }
  return ev;
}

// ── B · bb_rsi_momentum (the momentum hunter) ───────────────────────────────────────────────────
export const BBM = Object.freeze({
  bbBars: 20, bbSd: 2,           // Bollinger 20, 2 standard deviations (population), on 1h closes
  rsiBars: 14, rsiLong: 60, rsiShort: 40,   // Wilder RSI-14 on 1h closes
  rangeBars: 3, rangeWindows: 8, rangeMult: 2,   // skip when the last 3h range > 2× the average 3h range of the prior 24h
  cooldownH: 12,
});

/** Wilder RSI per hour over unbroken runs of hourly bars (a missing hour restarts the warm-up). hour → rsi. */
export function rsiByHour(hm, n = 14) {
  const out = new Map();
  let prev = null, prevHr = null, gains = [], losses = [], ag = null, al = null;
  for (const hr of [...hm.keys()].sort((a, b) => a - b)) {
    const c = hm.get(hr).c;
    if (prevHr == null || hr !== prevHr + 1) { gains = []; losses = []; ag = al = null; prev = c; prevHr = hr; continue; }
    const ch = c - prev, g = ch > 0 ? ch : 0, l = ch < 0 ? -ch : 0;
    if (ag == null) {
      gains.push(g); losses.push(l);
      if (gains.length === n) { ag = gains.reduce((s, x) => s + x, 0) / n; al = losses.reduce((s, x) => s + x, 0) / n; }
    } else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; }
    if (ag != null) out.set(hr, al === 0 ? (ag === 0 ? 50 : 100) : 100 - 100 / (1 + ag / al));
    prev = c; prevHr = hr;
  }
  return out;
}

const rangeOf = (hm, from, to) => {
  let hi = -Infinity, lo = Infinity;
  for (let k = from; k <= to; k++) { const b = hm.get(k); if (!b) return null; hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); }
  return hi - lo;
};

/** A 1h close outside its 20/2 Bollinger band, RSI-14 past 60/40, with the 4h trend, no volatility burst → follow. */
export function bbRsiMomentumEvents(cs, _pmap, _ctx, p = BBM) {
  const hm = hourMap(cs.candleHist);
  const trend = trend4hByHour(hm), rsi = rsiByHour(hm, p.rsiBars);
  const ev = [];
  let last = -Infinity;
  for (const hr of [...hm.keys()].sort((a, b) => a - b)) {
    if (hr - last < p.cooldownH) continue;
    const tr = trend.get(hr), r = rsi.get(hr);
    if (!tr || r == null) continue;
    const closes = [];
    for (let k = hr - p.bbBars + 1; k <= hr; k++) { const b = hm.get(k); if (!b) break; closes.push(b.c); }
    if (closes.length !== p.bbBars) continue;
    const mid = closes.reduce((s, x) => s + x, 0) / p.bbBars;
    const sd = Math.sqrt(closes.reduce((s, x) => s + (x - mid) ** 2, 0) / p.bbBars);
    const c = hm.get(hr).c;
    const side = tr === "UP" && c > mid + p.bbSd * sd && r > p.rsiLong ? "LONG"
      : tr === "DOWN" && c < mid - p.bbSd * sd && r < p.rsiShort ? "SHORT" : null;
    if (!side) continue;
    const now = rangeOf(hm, hr - p.rangeBars + 1, hr);
    let sum = 0, ok = now != null;
    for (let j = 1; ok && j <= p.rangeWindows; j++) {
      const rg = rangeOf(hm, hr - p.rangeBars + 1 - p.rangeBars * j, hr - p.rangeBars * j);
      if (rg == null) ok = false; else sum += rg;
    }
    if (!ok || !(sum > 0) || now > p.rangeMult * (sum / p.rangeWindows)) continue;
    ev.push({ t: (hr + 1) * H, side });
    last = hr;
  }
  return ev;
}

// ── 16 · session_fade_short + oi_div_reversal_4h_long — registered 2026-11-16, count from 2026-11-17T00:00Z ──────
// docs/research/one-sided-reads-prereg.md. Each is its parent's exact event, on ONE side only: session_fade's SHORT
// events (a NY-open rally, faded) and oi_div_reversal_4h's LONG events (a sharp 4h drop on falling OI, bought). Same
// event, same cooldown as the parent (the cooldown runs on the parent's events of both sides); the other side is
// dropped, nothing else changes. Found by reading the parents' per-side splits on 2026-11-16 (closed data), so they
// count only from their own date.
export function sessionFadeShortEvents(cs, pmap, ctx) {
  return sessionFadeEvents(cs, pmap, ctx).filter((e) => e.side === "SHORT");
}
export function oiDivReversal4hLongEvents(cs, pmap, ctx) {
  return oiDivReversal4hEvents(cs, pmap, ctx).filter((e) => e.side === "LONG");
}

// ── 19 · btc_lead_lag_short — signed by borst 2026-12-06, counts from 2026-12-07T00:00Z ─────────────────────────────
// docs/research/btc-lead-lag-short-prereg.md: btc_lead_lag's exact event, only when BTC's impulse was DOWN (the read
// goes SHORT). Every threshold, window and cooldown is the parent's (the cooldown runs on the parent's events of both
// sides). The registry runs it through the parent's shared run (btcLeadLagShortShared below): no second pass.
export function btcLeadLagShortEvents(cs, pmap, ctx) {
  return btcLeadLagEvents(cs, pmap, ctx).filter((e) => e.side === "SHORT");
}

// ── 22 · session_momentum_down_extreme — Batch 8, signed by borst 2026-12-07, counts from 2026-12-09T00:00Z ──
// docs/research/batch8-session-momentum-down-extreme-prereg.md: the parent session_momentum rule, gated to fire only
// when BTC's 4h trend is DOWN and BTC's 4h ATR-14 vol bucket is EXTREME at the event's own time. Same coin, same
// side, same time as the parent, so it goes in OVERLAP_PAIRS beside session_momentum, never stacked, and never beside
// session_fade (the opposite side of the same window).
// The gate reads the regime the way the diagnostic did (tools/explorers/failingReadsDiagnostic.mjs): the trend
// through regimeInputs + regimeAt, the vol through volAtFrom (rule v2), both at the event's own time, never live,
// never after. Either unread at t means the event does not fire. ctx.btcCandles is the scoreboard's hour → candle
// Map (axisbt btcCtxOf); the fingerprint tapes and the diagnostic pass the candle array, so both shapes are read.
// Built lazily per BTC series and memoised on it, as btcLeadLag's impulses are: the scoreboard runs this once per
// coin per build, and rebuilding the regime each time would be 19× the work.
const downExtremeMemo = new WeakMap(); // BTC candles (Map or array) → (t) => DOWN x EXTREME at t, or null (unread tape)
function downExtremeAt(btcCandles) {
  if (!btcCandles || typeof btcCandles !== "object") return null;
  let gate = downExtremeMemo.get(btcCandles);
  if (!gate) {
    const rows = btcCandles instanceof Map ? [...btcCandles.values()] : btcCandles;
    if (!Array.isArray(rows) || !rows.length) return null;
    let inputs = null;
    const trendAt = (t) => { inputs ||= regimeInputs(rows); return regimeAt(t, inputs, null).trend.state ?? null; };
    const volAt = volAtFrom(rows) || (() => null);
    gate = (t) => trendAt(t) === "DOWN" && volAt(t) === "EXTREME";
    downExtremeMemo.set(btcCandles, gate);
  }
  return gate;
}
export function sessionMomentumDownExtremeEvents(cs, pmap, ctx) {
  const gate = downExtremeAt(ctx?.btcCandles);
  if (!gate) return [];
  return sessionMomentumEvents(cs, pmap, ctx).filter((e) => gate(e.t));
}

// ── 23 · session_fade_up_normal — Batch 9, signed by borst 2026-12-08, counts from 2026-12-09T00:00Z ──
// docs/research/batch9-session-fade-up-normal-prereg.md: the parent session_fade rule, gated to fire only
// when BTC's 4h trend is UP and BTC's 4h ATR-14 vol bucket is NORMAL at the event's own time. Same coin, same
// side, same time as the parent, so it goes in OVERLAP_PAIRS beside session_fade, never stacked, and never beside
// session_momentum (the opposite side of the same window).
// The gate reads the regime the way the diagnostic did (tools/explorers/failingReadsDiagnostic.mjs): the trend
// through regimeInputs + regimeAt, the vol through volAtFrom (rule v2), both at the event's own time, never live,
// never after. Either unread at t means the event does not fire. ctx.btcCandles is the scoreboard's hour → candle
// Map (axisbt btcCtxOf); the fingerprint tapes and the diagnostic pass the candle array, so both shapes are read.
// Built lazily per BTC series and memoised on it, as btcLeadLag's impulses are: the scoreboard runs this once per
// coin per build, and rebuilding the regime each time would be 19× the work.
const upNormalMemo = new WeakMap(); // BTC candles (Map or array) → (t) => UP x NORMAL at t, or null (unread tape)
function upNormalAt(btcCandles) {
  if (!btcCandles || typeof btcCandles !== "object") return null;
  let gate = upNormalMemo.get(btcCandles);
  if (!gate) {
    const rows = btcCandles instanceof Map ? [...btcCandles.values()] : btcCandles;
    if (!Array.isArray(rows) || !rows.length) return null;
    let inputs = null;
    const trendAt = (t) => { inputs ||= regimeInputs(rows); return regimeAt(t, inputs, null).trend.state ?? null; };
    const volAt = volAtFrom(rows) || (() => null);
    gate = (t) => trendAt(t) === "UP" && volAt(t) === "NORMAL";
    upNormalMemo.set(btcCandles, gate);
  }
  return gate;
}
export function sessionFadeUpNormalEvents(cs, pmap, ctx) {
  const gate = upNormalAt(ctx?.btcCandles);
  if (!gate) return [];
  return sessionFadeEvents(cs, pmap, ctx).filter((e) => gate(e.t));
}

// One run per input series for a parent and its one-sided read (2026-11-16, scoreboard CPU budget). Keyed by the
// input array itself (session reads use only cs.candleHist, the OI fades only cs.oiHist), so a new or cut series is a
// new run and the answer is always the generator's own. Callers get a copy; the stored events are never handed out.
// `ctxKey` (2026-12-06, btc_lead_lag): a generator that also reads a context series (ctx.btcCandles) is keyed by BOTH
// arrays, so a run against another BTC series is never handed back.
function sharedRun(gen, key, ctxKey = null) {
  const seen = new WeakMap();
  return (cs, pmap, ctx) => {
    const src = cs?.[key];
    if (!src || typeof src !== "object") return gen(cs, pmap, ctx);
    let byCtx = seen.get(src);
    if (!byCtx) { byCtx = ctxKey ? new WeakMap() : new Map(); seen.set(src, byCtx); }
    const c = ctxKey ? ctx?.[ctxKey] : "_";
    if (ctxKey && (!c || typeof c !== "object")) return gen(cs, pmap, ctx);
    let ev = byCtx.get(c);
    if (!ev) { ev = gen(cs, pmap, ctx) || []; byCtx.set(c, ev); }
    return ev.slice();
  };
}
const sessionRun = sharedRun(sessionMomentumEvents, "candleHist");
const oi4hRun = sharedRun(oiDivReversal4hEvents, "oiHist");
const leadLagRun = sharedRun(btcLeadLagEvents, "candleHist", "btcCandles");
const flip = (e) => ({ t: e.t, side: e.side === "LONG" ? "SHORT" : "LONG" });
// Registry bodies: the same events as the exported functions above (explorerReads.test.mjs checks it hour by hour).
const sessionMomentumShared = (cs, pmap, ctx) => sessionRun(cs, pmap, ctx);
const sessionFadeShared = (cs, pmap, ctx) => sessionRun(cs, pmap, ctx).map(flip);
const sessionFadeShortShared = (cs, pmap, ctx) => sessionRun(cs, pmap, ctx).map(flip).filter((e) => e.side === "SHORT");
const oiDiv4hShared = (cs, pmap, ctx) => oi4hRun(cs, pmap, ctx);
const oiDiv4hLongShared = (cs, pmap, ctx) => oi4hRun(cs, pmap, ctx).filter((e) => e.side === "LONG");
// btc_lead_lag and btc_lead_lag_short (2026-12-06): one run of the parent's rule per coin + BTC series. The parent's
// rule, events and registration are unchanged (its fingerprint, readFingerprints.mjs, proves it).
const btcLeadLagShared = (cs, pmap, ctx) => leadLagRun(cs, pmap, ctx);
const btcLeadLagShortShared = (cs, pmap, ctx) => leadLagRun(cs, pmap, ctx).filter((e) => e.side === "SHORT");
// session_momentum_down_extreme (Batch 8, 2026-12-07): one run of the parent's rule per coin, then the DOWN x
// EXTREME gate at each event's own time. The parent's run is shared, not recomputed; the gate is per call, so a run
// against another BTC series is never handed back.
const sessionMomentumDownExtremeShared = (cs, pmap, ctx) => {
  const gate = downExtremeAt(ctx?.btcCandles);
  if (!gate) return [];
  return sessionRun(cs, pmap, ctx).filter((e) => gate(e.t));
};
// session_fade_up_normal (Batch 9, 2026-12-08): one run of the parent's rule per coin, faded, then the UP x
// NORMAL gate at each event's own time. The parent's run is shared, not recomputed; the gate is per call, so a run
// against another BTC series is never handed back.
const sessionFadeUpNormalShared = (cs, pmap, ctx) => {
  const gate = upNormalAt(ctx?.btcCandles);
  if (!gate) return [];
  return sessionRun(cs, pmap, ctx).map(flip).filter((e) => gate(e.t));
};
// disbelief_squeeze_long (Wave 1, 2026-12-08): one run of the rule per coin, keyed by the deciding oi:hist series
// (the candles are rebuilt with it per coin per build, so a new candle series is a new run). The gate is a lookup
// per event — the funding rank is computed once per hour in the run, never per coin per build.
const disbeliefRun = sharedRun(disbeliefSqueezeLongEvents, "oiHist");
const disbeliefSqueezeLongShared = (cs, pmap, ctx) => disbeliefRun(cs, pmap, ctx);
// liquidation_flush_absorb (Wave 1, 2026-12-08): one run of the rule per coin, keyed by the deciding liq:hist series
// (the flush row is the trigger; the confirmations are lookups per event).
const lfaRun = sharedRun(liquidationFlushAbsorbEvents, "liqHist");
const liquidationFlushAbsorbShared = (cs, pmap, ctx) => lfaRun(cs, pmap, ctx);
// sfp_oi_trap (Wave 1, 2026-12-09): one run of the rule per coin, keyed by the deciding candleHist series
// (the wick is the trigger; the OI jump is a lookup per wick hour, and the oi series is rebuilt with the
// candles per coin per build, so a new candle series is a new run).
const sfpRun = sharedRun(sfpOiTrapEvents, "candleHist");
const sfpOiTrapShared = (cs, pmap, ctx) => sfpRun(cs, pmap, ctx);
// Each shared body names the exported rule it runs (`source`), so a test can check the grader still calls the shared
// rule itself (moved, not copied), e.g. oiDivReversal.test.mjs for the brain's live gate.
for (const [g, src] of [[sessionMomentumShared, sessionMomentumEvents], [sessionFadeShared, sessionFadeEvents], [sessionFadeShortShared, sessionFadeShortEvents], [oiDiv4hShared, oiDivReversal4hEvents], [oiDiv4hLongShared, oiDivReversal4hLongEvents], [btcLeadLagShared, btcLeadLagEvents], [btcLeadLagShortShared, btcLeadLagShortEvents], [sessionMomentumDownExtremeShared, sessionMomentumDownExtremeEvents], [sessionFadeUpNormalShared, sessionFadeUpNormalEvents], [disbeliefSqueezeLongShared, disbeliefSqueezeLongEvents], [liquidationFlushAbsorbShared, liquidationFlushAbsorbEvents], [sfpOiTrapShared, sfpOiTrapEvents]]) Object.defineProperty(g, "source", { value: src });

// ── Batch 6 (docs/research/explorer-drafts-6.md), signed by borst 2026-11-30 ("Register the two signed reads") ──────
// The two bodies and their helpers moved UNCHANGED from the batch-6 drafts file. A changed rule = a new name.
// Mid-rank of x among vals[lo..hi) (ties count half). null on an empty window.
function rankIn(vals, lo, hi, x) {
  const n = hi - lo;
  if (n <= 0) return null;
  let below = 0, equal = 0;
  for (let k = lo; k < hi; k++) { const v = vals[k]; if (v < x) below++; else if (v === x) equal++; }
  return (below + equal / 2) / n;
}

// hour → value, for the hours where `f(hour)` is finite; plus the sorted hour list (for sliding windows).
function series(hours, f) {
  const hs = [], vs = [];
  for (const h of hours) { const v = f(h); if (Number.isFinite(v)) { hs.push(h); vs.push(v); } }
  return { hs, vs };
}

// For each index i: the start of the prior window [h − lookbackH, h) in `hs` (a sliding pointer).
function windowStarts(hs, lookbackH) {
  const lo = new Array(hs.length);
  let p = 0;
  for (let i = 0; i < hs.length; i++) { while (p < i && hs[p] < hs[i] - lookbackH) p++; lo[i] = p; }
  return lo;
}

// ── 18 · oi_trend_confirm — registered 2026-11-30, counts from 2026-12-01T00:00Z ─────────────────────────────────────────────────────────────────────────
// At an oi:hist row (hour h) with a row exactly 24h earlier: the 24h price move ranks at or above the 80th percentile of
// the coin's |24h move| over the prior 30 days (≥ 360 hourly samples), open interest ROSE ≥ 3% over the same 24h, and
// funding is not crowded on that side: for a move up, funding ranks ≤ 70th percentile of its prior 30 days; for a move
// down, ≥ 30th. Follow the move. Cooldown 24h per coin. The claim: fresh positions opening into a strong move, without
// the crowd already paying for it, keep pushing.
// Not a mirror of oi_div_reversal (that one fades a ≥ p90 move on FALLING OI and never fires on rising OI) nor of
// oi_coil_break (that one needs a FLAT tape). It would sit in the overlap block beside oi_div_reversal for the count.
export const OI_TREND = Object.freeze({ movePct: 0.8, oiRise: 0.03, fundMaxLong: 0.7, fundMinShort: 0.3, lookbackH: MONTH_H, minHistory: 360, cooldownH: 24 });
export function oiTrendConfirmEvents(cs, _pmap, _ctx, p = OI_TREND) {
  const om = oiMap(cs.oiHist);
  const hours = [...om.keys()].sort((a, b) => a - b);
  const mv = series(hours, (h) => { const a = om.get(h), b = om.get(h - 24); return b && b.price > 0 ? a.price / b.price - 1 : NaN; });
  const absMv = mv.vs.map(Math.abs), mvLo = windowStarts(mv.hs, p.lookbackH);
  const fd = series(hours, (h) => { const f = Number(om.get(h).funding); return Number.isFinite(f) ? f : NaN; });
  const fdIdx = new Map(fd.hs.map((h, i) => [h, i])), fdLo = windowStarts(fd.hs, p.lookbackH);
  const ev = [];
  let last = -Infinity;
  for (let i = 0; i < mv.hs.length; i++) {
    const h = mv.hs[i], r = mv.vs[i];
    if (r === 0 || h - last < p.cooldownH || i - mvLo[i] < p.minHistory) continue;
    const a = om.get(h), b = om.get(h - 24);
    if (!(Number(a.oi) > 0 && Number(b.oi) > 0) || !(a.oi / b.oi - 1 >= p.oiRise)) continue;
    if (!(rankIn(absMv, mvLo[i], i, absMv[i]) >= p.movePct)) continue;
    const j = fdIdx.get(h);
    if (j == null || j - fdLo[j] < p.minHistory) continue;
    const fr = rankIn(fd.vs, fdLo[j], j, fd.vs[j]);
    if (r > 0 ? !(fr <= p.fundMaxLong) : !(fr >= p.fundMinShort)) continue;
    ev.push({ t: Number(a.t), side: r > 0 ? "LONG" : "SHORT" });
    last = h;
  }
  return ev;
}

// ── 22 · disbelief_squeeze_long — Wave 1, signed by borst 2026-12-08, counts from 2026-12-09T00:00Z ──
// docs/research/wave1-disbelief-squeeze-long-prereg.md: at an oi:hist row (hour h) with a row exactly 24h earlier,
// the hourly close at h is above the highest high of the prior 24 hourly candles (any of the 24 missing → no fire)
// while funding at h ranks at or below the 50th percentile of the coin's own prior 30 days of funding (mid-rank,
// ≥ 360 hourly samples). LONG only, stamped at the deciding candle's close (c.t + 1h, the repo convention for
// candle-decided reads — the oi row's time would leave the live brain an hour behind the graded entry).
// Cooldown 24h per coin. The claim: a 24h-high breakout made against a disbelieving crowd squeezes further than
// one made with the crowd already long.
// Patterned off oi_trend_confirm (same oi:hist rows, same 30-day percentile ranks against the coin's own history,
// same 24h cooldown) — but a different bet: no OI-rise condition, no move-size rank, and the funding bar is the
// median, not the 70th percentile. The fuller four-condition version (breakout + OI +3% + low funding + rising spot
// CVD) was power-checked first and fires only ~9 times in 60 days on the main card — too sparse to grade — so the
// OI and spot-CVD conditions are NOT part of this rule. Partial overlap with oi_trend_confirm (26% main) and
// oi_coil_break (36% main), same coin and side within 24h, so it sits beside both in OVERLAP_PAIRS.
export const DISBELIEF_SQUEEZE = Object.freeze({ fundMax: 0.5, lookbackH: MONTH_H, minHistory: 360, cooldownH: 24 });
export function disbeliefSqueezeLongEvents(cs, _pmap, _ctx, p = DISBELIEF_SQUEEZE) {
  const om = oiMap(cs.oiHist);
  const cbh = candleMap(cs.candleHist);
  if (!om.size || !cbh.size) return [];
  const hours = [...om.keys()].sort((a, b) => a - b);
  const fd = series(hours, (h) => { const f = Number(om.get(h).funding); return Number.isFinite(f) ? f : NaN; });
  const fdIdx = new Map(fd.hs.map((h, i) => [h, i])), fdLo = windowStarts(fd.hs, p.lookbackH);
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < p.cooldownH) continue;
    const a = om.get(h), b = om.get(h - 24);
    if (!a || !b) continue;
    // Breakout: close(h) above the highest high of the prior 24 hourly candles; any missing candle → no fire.
    const c = cbh.get(h);
    if (!c) continue;
    let hi = -Infinity, ok = true;
    for (let k = h - 24; k < h; k++) { const cc = cbh.get(k); if (!cc) { ok = false; break; } if (cc.h > hi) hi = cc.h; }
    if (!ok || !(c.c > hi)) continue;
    // Disbelief: funding at h at or below its own prior-30-day median (≥ 360 hourly samples).
    const j = fdIdx.get(h);
    if (j == null || j - fdLo[j] < p.minHistory) continue;
    const fr = rankIn(fd.vs, fdLo[j], j, fd.vs[j]);
    if (fr == null || !(fr <= p.fundMax)) continue;
    // Stamp at the deciding candle's close (c.t + H), the repo convention for candle-decided reads:
    // the oi row's time (h:00 + 2 min) is before the candle at h has closed, so the live brain would
    // see no event at the parity tick and enter ~an hour later than the graded entry.
    ev.push({ t: Number(c.t) + H, side: "LONG" });
    last = h;
  }
  return ev;
}

// ── 23 · liquidation_flush_absorb — Wave 1, signed by borst 2026-12-08 (main-card-only), counts from 2026-12-09T00:00Z ──
// docs/research/wave1-liquidation-flush-absorb-prereg.md: decided at a liq:hist row (time t) that classifies as a
// flush — the row's liquidation magnitude on a side is ≥ 2.5× the trailing median of that side (liqFlushEventsFromHist).
// LONG after a DOWN flush (longs liquidated), SHORT after an UP flush (shorts squeezed). Three confirmations, all read
// on data closed by t: funding at the oi:hist row at h = hourBucket(t) ranks p20–p80 of the coin's own prior 30 days
// (mid-rank, ≥ 360 hourly samples); spot CVD imbalance Σ(buy − sell) ÷ Σ(buy + sell) over h−3 … h is on the flush side
// (≥ 3 of the 4 hours present), the spot_absorb fold; and the flush hour's candle (h−1) close-to-close move is at
// least 0.5× H4 ATR-14 as a fraction of price (h4Atr14FracAt). Stamped at the liq row time t — the brain's decision
// time: the liq row lands on the :17 hourly cron, after the oi row at h (+2 min), the spot row at h (+3 min) and the
// close of candle (h−1), so the live brain sees the event at t and enters at the graded entry (the disbelief lesson:
// stamp at the decision time, never a later row time). Cooldown 24h per coin.
// Main-card-only by data, not by design: no holdout coin has a liq:hist series, so there is no holdout line.
// Partial overlap with basis_x_liqflush (59% main), same coin and side within 24h, so it sits beside it in OVERLAP_PAIRS.
export const LIQUIDATION_FLUSH_ABSORB = Object.freeze({ fundLo: 0.2, fundHi: 0.8, lookbackH: MONTH_H, minHistory: 360, windowH: 4, minRows: 3, atrMult: 0.5, cooldownH: 24 });
export function liquidationFlushAbsorbEvents(cs, _pmap, _ctx, p = LIQUIDATION_FLUSH_ABSORB) {
  const flushes = liqFlushEventsFromHist(cs.liqHist);
  if (!flushes.length) return [];
  const om = oiMap(cs.oiHist);
  const cbh = candleMap(cs.candleHist);
  const spot = byHour(cs.spotCvdHist, (r) => Number.isFinite(Number(r.buy)) && Number.isFinite(Number(r.sell)));
  if (!om.size || !cbh.size || !spot.size) return [];
  const hours = [...om.keys()].sort((a, b) => a - b);
  const fd = series(hours, (h) => { const f = Number(om.get(h).funding); return Number.isFinite(f) ? f : NaN; });
  const fdIdx = new Map(fd.hs.map((h, i) => [h, i])), fdLo = windowStarts(fd.hs, p.lookbackH);
  const imb = (h) => {
    let b = 0, s = 0, n = 0;
    for (let k = h - p.windowH + 1; k <= h; k++) { const r = spot.get(k); if (!r) continue; b += Number(r.buy); s += Number(r.sell); n++; }
    return n >= p.minRows && b + s > 0 ? (b - s) / (b + s) : null;
  };
  const atrAt = atrMemo(cbh);
  const ev = [];
  let last = -Infinity;
  for (const f of flushes) {
    const h = hourBucket(f.t);
    if (h - last < p.cooldownH) continue;
    // Funding reset: funding at the oi row at h in the middle of its own prior 30 days (≥ 360 samples).
    const j = fdIdx.get(h);
    if (j == null || j - fdLo[j] < p.minHistory) continue;
    const fr = rankIn(fd.vs, fdLo[j], j, fd.vs[j]);
    if (fr == null || !(fr >= p.fundLo && fr <= p.fundHi)) continue;
    // Spot absorb: the spot imbalance over h−3 … h is on the flush side.
    const si = imb(h);
    if (si == null) continue;
    if (f.side === "LONG" && !(si > 0)) continue;
    if (f.side === "SHORT" && !(si < 0)) continue;
    // Violence: the flush hour's candle (h−1) moved at least 0.5× H4 ATR-14, close to close.
    const c1 = cbh.get(h - 1), c2 = cbh.get(h - 2);
    if (!c1 || !c2 || !(c1.c > 0)) continue;
    const move = Math.abs(c1.c - c2.c) / c1.c;
    const atr = atrAt(h - 1);
    if (!(atr > 0) || !(move >= p.atrMult * atr)) continue;
    // Stamp at the liq row time t, the decision time (see header): every confirmation above reads data
    // closed by t, so the live brain decides this event at t, not an hour later.
    ev.push({ t: f.t, side: f.side });
    last = h;
  }
  return ev;
}

// ── 24 · sfp_oi_trap — Wave 1, signed by borst 2026-12-09, counts from 2026-12-10T00:00Z ──
// docs/research/wave1-sfp-oi-trap-prereg.md: at an hourly candle (hour h), the candle's high exceeds the highest
// high of the prior 24 hourly candles (upside wick, SHORT fade) or its low goes below the lowest low of the prior
// 24 (downside wick, LONG fade) — all 24 prior candles present, any missing → no fire — and OI at hour h is at
// least 2% above OI at hour h−1 (both rows present, OI > 0), and the close is back inside the range on candle h
// or, failing that, on candle h+1 against the SAME level (not recomputed). Stamped at the confirming candle's
// close (c.t + 1h, the Option 1 convention). Two-sided, 24h cooldown. If one candle wicks both ways and both
// sides confirm, the deeper wick (in % beyond its level) wins. The claim: a failed sweep with fresh money behind
// it (OI up on the hour) reverses further than a bare wick — the OI filter does the selecting (421 wick-only
// fires in 60 days on main, 134 with OI). Partial overlap with level_reclaim (41% main vs 22% at chance), so it
// sits beside it in OVERLAP_PAIRS.
export const SFP_OI_TRAP = Object.freeze({ oiRise: 0.02, lookbackH: 24, cooldownH: 24 });
export function sfpOiTrapEvents(cs, _pmap, _ctx, p = SFP_OI_TRAP) {
  const om = oiMap(cs.oiHist);
  const cbh = candleMap(cs.candleHist);
  if (!om.size || !cbh.size) return [];
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < p.cooldownH) continue;
    // The 24h range: highest high / lowest low of the prior 24 hourly candles; any missing → no fire.
    let hi = -Infinity, lo = Infinity, ok = true;
    for (let k = h - p.lookbackH; k < h; k++) { const cc = cbh.get(k); if (!cc) { ok = false; break; } if (cc.h > hi) hi = cc.h; if (cc.l < lo) lo = cc.l; }
    if (!ok) continue;
    const c = cbh.get(h);
    const wickUp = c.h > hi, wickDown = c.l < lo;
    if (!wickUp && !wickDown) continue;
    // The trap: OI at hour h at least 2% above OI at hour h−1 — positions piled in during the hour leading up
    // to the wick. The oi row at h lands at h:00 + 2 min, so this is known before either confirming candle
    // closes (clean parity, the disbelief convention).
    const a = om.get(h), b = om.get(h - 1);
    if (!a || !b || !(Number(a.oi) > 0) || !(Number(b.oi) > 0)) continue;
    if (!(Number(a.oi) / Number(b.oi) - 1 >= p.oiRise)) continue;
    // Close back inside: on the wick bar, or on the next bar against the SAME level (not recomputed).
    const back = (side, close) => (side === "SHORT" ? close < hi : close > lo);
    const depthUp = wickUp ? (c.h - hi) / hi : -Infinity;
    const depthDown = wickDown ? (lo - c.l) / lo : -Infinity;
    const cands = [];
    if (wickUp && back("SHORT", c.c)) cands.push({ side: "SHORT", t: Number(c.t) + H, depth: depthUp });
    if (wickDown && back("LONG", c.c)) cands.push({ side: "LONG", t: Number(c.t) + H, depth: depthDown });
    if (!cands.length) {
      const c2 = cbh.get(h + 1);
      if (c2) {
        if (wickUp && back("SHORT", c2.c)) cands.push({ side: "SHORT", t: Number(c2.t) + H, depth: depthUp });
        if (wickDown && back("LONG", c2.c)) cands.push({ side: "LONG", t: Number(c2.t) + H, depth: depthDown });
      }
    }
    if (!cands.length) continue;
    // Both sides same hour: the deeper wick wins (a tiebreak only — zero such hours in the 60-day window).
    cands.sort((x, y) => y.depth - x.depth);
    ev.push({ t: cands[0].t, side: cands[0].side });
    last = h;
  }
  return ev;
}

// ── 19 · or_squeeze_break — registered 2026-11-30, counts from 2026-12-01T00:00Z ─────────────────────────────────────────────────────────────────────────
// The UTC day's opening range (the 00:00–03:59 bars' high and low) is tight: its width as a fraction of the 03:00 bar's
// close ranks at or below the 30th percentile of the coin's own opening-range widths over the prior 30 days (≥ 20 days
// counted). The first hourly close of that day from 04:00 to 19:59 outside the range → follow the break at that close
// (above → LONG, below → SHORT). One event per coin per day. Candles only.
// Cousin of oi_coil_break (a flat tape that breaks), but timed by the UTC day and needing no OI: it would sit in the
// overlap block beside it. Not session_momentum (a fixed NY-open window, no range).
export const OR_SQ = Object.freeze({ orH: 4, lastH: 20, maxRank: 0.3, lookbackD: 30, minDays: 20 });
export function orSqueezeBreakEvents(cs, _pmap, _ctx, p = OR_SQ) {
  const cbh = candleMap(cs.candleHist);
  if (!cbh.size) return [];
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const days = [...new Set(hours.map((h) => Math.floor(h / 24)))].sort((a, b) => a - b);
  const widths = new Map(); // day → opening-range width (fraction), only for days with all orH bars
  const ranges = new Map();
  for (const d of days) {
    let hi = -Infinity, lo = Infinity, ok = true;
    for (let k = 0; k < p.orH; k++) { const c = cbh.get(d * 24 + k); if (!c) { ok = false; break; } if (c.h > hi) hi = c.h; if (c.l < lo) lo = c.l; }
    const last = cbh.get(d * 24 + p.orH - 1);
    if (!ok || !(last.c > 0) || !(hi > lo)) continue;
    widths.set(d, (hi - lo) / last.c);
    ranges.set(d, { hi, lo });
  }
  const ev = [];
  for (const d of days) {
    const w = widths.get(d);
    if (w == null) continue;
    const prior = [];
    for (let k = d - p.lookbackD; k < d; k++) if (widths.has(k)) prior.push(widths.get(k));
    if (prior.length < p.minDays || !(rankIn(prior, 0, prior.length, w) <= p.maxRank)) continue;
    const { hi, lo } = ranges.get(d);
    for (let k = p.orH; k < p.lastH; k++) {
      const c = cbh.get(d * 24 + k);
      if (!c) continue;
      if (c.c > hi || c.c < lo) { ev.push({ t: Number(c.t) + H, side: c.c > hi ? "LONG" : "SHORT" }); break; }
    }
  }
  return ev;
}

// ── Batch 7 (docs/research/explorer-drafts-7.md), signed by borst 2026-12-07 ("Sign both") ──────
// The two bodies and their helpers moved UNCHANGED from the batch-7 drafts file. A changed rule = a new name.
// The funding rank at each oi:hist hour vs the coin's own prior 30 days (≥ minHistory rows). hour → rank.
function fundingRanks(om, lookbackH, minHistory) {
  const hours = [...om.keys()].sort((a, b) => a - b);
  const fd = series(hours, (h) => { const f = Number(om.get(h).funding); return Number.isFinite(f) ? f : NaN; });
  const lo = windowStarts(fd.hs, lookbackH);
  const out = new Map();
  for (let i = 0; i < fd.hs.length; i++) if (i - lo[i] >= minHistory) out.set(fd.hs[i], rankIn(fd.vs, lo[i], i, fd.vs[i]));
  return out;
}

// ── 20 · spot_lead_basis — registered 2026-12-07, counts from 2026-12-08T00:00Z ─────────────────
// basis = (OKX perp − OKX spot) ÷ spot (basis:hist, hourly). At a basis row (hour h) with a row exactly 4h earlier: the
// 4h CHANGE in basis ranks in the bottom 10% of the coin's own 4h changes over the prior 30 days (≥ 360) — spot ran
// ahead of the perp — while the perp's own 4h |move| (oi:hist price spine, rows at h and h − 4) ranks at or below its
// 30-day median (the perp sat flat) → LONG (the perp follows spot), stamped at the basis row. The mirror (basis change
// in the top 10%: spot fell away from a flat perp) → SHORT. Cooldown 12h per coin. Coins with no basis (ARB, WLD) never
// fire. The claim: when spot moves and the perp book hasn't, the perp catches up.
// Not funding_basis_split (a basis LEVEL vs funding) nor spot_absorb (CVD imbalances): it goes in OVERLAP_PAIRS beside
// both for the count.
export const SPOT_LEAD = Object.freeze({ windowH: 4, lo: 0.1, hi: 0.9, flatRank: 0.5, lookbackH: MONTH_H, minHistory: 360, cooldownH: 12 });
export function spotLeadBasisEvents(cs, _pmap, _ctx, p = SPOT_LEAD) {
  const bm = byHour(cs.basisHist, (r) => Number.isFinite(Number(r.basisPct)));
  const om = oiMap(cs.oiHist);
  if (!bm.size || !om.size) return [];
  const bHours = [...bm.keys()].sort((a, b) => a - b);
  const db = series(bHours, (h) => { const b0 = bm.get(h - p.windowH); return b0 ? Number(bm.get(h).basisPct) - Number(b0.basisPct) : NaN; });
  const dbLo = windowStarts(db.hs, p.lookbackH);
  const oHours = [...om.keys()].sort((a, b) => a - b);
  const mv = series(oHours, (h) => { const a = om.get(h), b = om.get(h - p.windowH); return b && b.price > 0 ? Math.abs(a.price / b.price - 1) : NaN; });
  const mvIdx = new Map(mv.hs.map((h, i) => [h, i])), mvLo = windowStarts(mv.hs, p.lookbackH);
  const ev = [];
  let last = -Infinity;
  for (let i = 0; i < db.hs.length; i++) {
    const h = db.hs[i];
    if (h - last < p.cooldownH || i - dbLo[i] < p.minHistory) continue;
    const rank = rankIn(db.vs, dbLo[i], i, db.vs[i]);
    const side = rank <= p.lo ? "LONG" : rank >= p.hi ? "SHORT" : null;
    if (!side) continue;
    const j = mvIdx.get(h);
    if (j == null || j - mvLo[j] < p.minHistory) continue;
    if (!(rankIn(mv.vs, mvLo[j], j, mv.vs[j]) <= p.flatRank)) continue;
    ev.push({ t: Number(bm.get(h).t), side });
    last = h;
  }
  return ev;
}

// ── 21 · spot_buys_crowded_perp — registered 2026-12-07, counts from 2026-12-08T00:00Z ──────────
// At an oi:hist row (hour h): the SPOT book's taker imbalance over the last 4 hours (Σ(buy − sell) ÷ Σ(buy + sell) on
// spotcvd:hist, ≥ 3 of the 4 hours present, spot_absorb's own fold) ranks in the top 10% of its own prior 14 days (≥ 120
// values) while perp funding ranks in the bottom 30% of its prior 30 days (the perp crowd leans short or isn't paying
// to be long) → LONG; the mirror (spot imbalance bottom 10%, funding top 30%) → SHORT. Stamped at the oi:hist row.
// Cooldown 12h per coin. The claim: real spot buying into a perp crowd leaning the other way moves the perp.
// spotcvd:hist starts 2026-11-05, so its 14-day window first fills ~2026-11-19: the count is short by construction.
// A cousin of spot_absorb (perp imbalance + OI flat): OVERLAP_PAIRS beside it.
export const SPOT_CROWDED = Object.freeze({ windowH: 4, minRows: 3, spotLookbackH: 14 * DAY_H, spotMinHistory: 120, spotHi: 0.9, spotLo: 0.1,
  fundLookbackH: MONTH_H, fundMinHistory: 360, fundLongMax: 0.3, fundShortMin: 0.7, cooldownH: 12 });
export function spotBuysCrowdedPerpEvents(cs, _pmap, _ctx, p = SPOT_CROWDED) {
  const spot = byHour(cs.spotCvdHist, (r) => Number.isFinite(Number(r.buy)) && Number.isFinite(Number(r.sell)));
  const om = oiMap(cs.oiHist);
  if (!spot.size || !om.size) return [];
  const imb = (h) => {
    let b = 0, s = 0, n = 0;
    for (let k = h - p.windowH + 1; k <= h; k++) { const r = spot.get(k); if (!r) continue; b += Number(r.buy); s += Number(r.sell); n++; }
    return n >= p.minRows && b + s > 0 ? (b - s) / (b + s) : NaN;
  };
  const si = series([...spot.keys()].sort((a, b) => a - b), imb);
  const siIdx = new Map(si.hs.map((h, i) => [h, i])), siLo = windowStarts(si.hs, p.spotLookbackH);
  const fr = fundingRanks(om, p.fundLookbackH, p.fundMinHistory);
  const ev = [];
  let last = -Infinity;
  for (const h of [...om.keys()].sort((a, b) => a - b)) {
    if (h - last < p.cooldownH) continue;
    const j = siIdx.get(h), f = fr.get(h);
    if (j == null || f == null || j - siLo[j] < p.spotMinHistory) continue;
    const sr = rankIn(si.vs, siLo[j], j, si.vs[j]);
    const side = sr >= p.spotHi && f <= p.fundLongMax ? "LONG" : sr <= p.spotLo && f >= p.fundShortMin ? "SHORT" : null;
    if (!side) continue;
    ev.push({ t: Number(om.get(h).t), side });
    last = h;
  }
  return ev;
}

export const EXPLORER_READS = Object.freeze([
  Object.freeze({ name: "level_reclaim", label: "Prior-day high/low swept and reclaimed", gen: levelReclaimEvents }),
  Object.freeze({ name: "oi_div_reversal", label: "Extreme 24h move on falling OI, faded", gen: oiDivReversalEvents }),
  Object.freeze({ name: "session_momentum", label: "NY open drive (13–15 UTC), followed", gen: sessionMomentumShared }),
  Object.freeze({ name: "confluence_follow", label: "Funding × OI confluence, traded with the crowd", gen: confluenceFollowEvents }),
  // batch 2, registered 2026-10-27 (docs/research/oi-div-reversal-4h-prereg.md)
  Object.freeze({ name: "oi_div_reversal_4h", label: "Extreme 4h move on falling OI, faded", gen: oiDiv4hShared }),
  // batch 2, registered 2026-10-27 (docs/research/oi-coil-break-prereg.md)
  Object.freeze({ name: "oi_coil_break", label: "OI builds into a flat tape, range break followed", gen: oiCoilBreakEvents }),
  // batch 3, registered 2026-11-06 (session-fade-prereg.md, level-reclaim-tight-prereg.md, spot-absorb-prereg.md)
  Object.freeze({ name: "session_fade", label: "NY open drive (13–15 UTC), faded", gen: sessionFadeShared }),
  Object.freeze({ name: "level_reclaim_tight", label: "Level reclaim, only when the coin is quiet for itself", gen: levelReclaimTightEvents }),
  Object.freeze({ name: "spot_absorb", label: "Perp-led move, spot on the other side, OI flat: follow spot", gen: spotAbsorbEvents }),
  // batch 4, registered 2026-11-07 (btc-lead-lag-prereg.md)
  Object.freeze({ name: "btc_lead_lag", label: "BTC impulse, lagging alt follows", gen: btcLeadLagShared }),
  // batch 4, registered 2026-11-07 (funding-basis-split-prereg.md)
  Object.freeze({ name: "funding_basis_split", label: "Funding and basis disagree: follow the basis", gen: fundingBasisSplitEvents }),
  // lens reads, registered 2026-11-14 (lens-reads-prereg.md A)
  Object.freeze({ name: "smart_consensus_2x", label: "Tracked traders agree 2 to 1: follow them", gen: smartConsensus2xEvents }),
  // scanner reads, registered 2026-11-16 (scanner-reads-prereg.md, the two Bankr scanners)
  Object.freeze({ name: "shelf_breakdown_short", label: "Breakdown under a 24h shelf in a 4h downtrend, on volume: short", gen: shelfBreakdownShortEvents }),
  Object.freeze({ name: "bb_rsi_momentum", label: "Close outside the 20/2 band, RSI past 60/40, with the 4h trend: follow", gen: bbRsiMomentumEvents }),
  // one-sided reads, registered 2026-11-16 (one-sided-reads-prereg.md): a parent's exact event on one side
  Object.freeze({ name: "session_fade_short", label: "NY open rally (13–15 UTC), faded: short only", gen: sessionFadeShortShared }),
  Object.freeze({ name: "oi_div_reversal_4h_long", label: "Sharp 4h drop on falling OI, bought: long only", gen: oiDiv4hLongShared }),
  // batch 6, registered 2026-11-30 (batch6-oi-trend-confirm-prereg.md, batch6-or-squeeze-break-prereg.md)
  Object.freeze({ name: "oi_trend_confirm", label: "Strong 24h move on rising OI, funding not crowded: follow", gen: oiTrendConfirmEvents }),
  Object.freeze({ name: "or_squeeze_break", label: "Tight UTC opening range, broken later that day: follow", gen: orSqueezeBreakEvents }),
  // one-sided read, registered 2026-12-06 (btc-lead-lag-short-prereg.md, signed by borst in session)
  Object.freeze({ name: "btc_lead_lag_short", label: "BTC impulse down, lagging alt follows: short only", gen: btcLeadLagShortShared }),
  // batch 7, registered 2026-12-07 (batch7-spot-lead-basis-prereg.md, batch7-spot-buys-crowded-perp-prereg.md)
  Object.freeze({ name: "spot_lead_basis", label: "Spot leads a flat perp (basis 4h change)", gen: spotLeadBasisEvents }),
  Object.freeze({ name: "spot_buys_crowded_perp", label: "Spot buying into a crowded perp", gen: spotBuysCrowdedPerpEvents }),
  // batch 8, registered 2026-12-07 (batch8-session-momentum-down-extreme-prereg.md)
  Object.freeze({ name: "session_momentum_down_extreme", label: "NY open drive (13–15 UTC), followed, only in a BTC 4h downtrend with extreme vol", gen: sessionMomentumDownExtremeShared }),
  // batch 9, registered 2026-12-08 (batch9-session-fade-up-normal-prereg.md)
  Object.freeze({ name: "session_fade_up_normal", label: "NY open drive (13–15 UTC), faded, only in a BTC 4h uptrend with normal vol", gen: sessionFadeUpNormalShared }),
  // wave 1, registered 2026-12-08 (wave1-disbelief-squeeze-long-prereg.md)
  Object.freeze({ name: "disbelief_squeeze_long", label: "24h-high breakout while funding sits at or below its own 30-day median: long", gen: disbeliefSqueezeLongShared }),
  // wave 1, registered 2026-12-09 (wave1-liquidation-flush-absorb-prereg.md, main-card-only: no holdout line)
  Object.freeze({ name: "liquidation_flush_absorb", label: "Liquidation flush absorbed by spot, funding reset, 0.5× 4h ATR move", gen: liquidationFlushAbsorbShared }),
  // wave 1, registered 2026-12-09 (wave1-sfp-oi-trap-prereg.md)
  Object.freeze({ name: "sfp_oi_trap", label: "24h extreme swept on an OI jump, close back inside within 2 bars: fade the failed sweep", gen: sfpOiTrapShared }),
  // registered <signing> (oi-coil-break-v2-prereg.md): oi_coil_break with the cooldown applied in break order
  Object.freeze({ name: "oi_coil_break_v2", label: "v2 · OI builds into a flat tape, range break followed", gen: oiCoilBreakV2Events }),
  // batch 10, registered 2026-12-18 (batch10-relative-reversal-prereg.md, signed by borst in session): the coin's 24h
  // move against the 11 main-card coins' median, at its own 3rd / 97th percentile, faded. Body relativeReversal.mjs;
  // reads the 11-coin basket from its context (axisbt buildEvents builds it from the main card only).
  Object.freeze({ name: "relative_reversal", label: "Coin pushed to an extreme against the 11-coin group, faded", gen: relativeReversalEvents }),
  // batch 11, registered 2026-12-19 (batch11-basis-relative-fade-prereg.md, signed by borst, PR #764): the coin's OKX
  // basis against the nine basis coins' median basis, at its own 3rd / 97th percentile, faded. Body basisRelativeFade.mjs
  // (moved unchanged from the drafts file); reads the basis group from its context (axisbt builds it from the main card).
  Object.freeze({ name: "basis_relative_fade", label: "Coin's perp basis at an extreme against the 9-coin group's median basis, faded", gen: basisRelativeFadeEvents }),
  // batch 13, counts from 2026-12-23 (batch13-oi-coil-break-okx-prereg.md, signed by borst in session 2026-12-22):
  // oi_coil_break_v2's rule on OKX's open interest. One idea with v1 and v2 (OVERLAP_PAIRS, one family).
  Object.freeze({ name: "oi_coil_break_okx", label: "OKX positions build in a flat tape, range break followed", gen: oiCoilBreakOkxEvents }),
  // batch 12, counts from 2026-12-23 (batch12-range-z-fade-prereg.md, signed by borst in session 2026-12-22): flat for three
  // days, then stretched from its own average, faded. Body rangeZFade.mjs. One family with level_reclaim, and paired with it.
  Object.freeze({ name: "range_z_fade", label: "Stretched inside a flat range: fade it", gen: rangeZFadeEvents }),
  // batch 14, counts from 2026-12-24 (batch14-xs-regime-momo-prereg.md, paper only): the strongest coins vs BTC on a dip in
  // an up trend, the weakest on a bounce in a down trend. Body xsRegimeMomo.mjs; reads the 11-coin group from its context.
  Object.freeze({ name: "xs_regime_momo", label: "Strongest coins on a dip, weakest on a bounce, with BTC’s 4h trend", gen: xsRegimeMomoEvents }),
  // batch 15 · docs/research/batch15-oi-flush-snap-prereg.md: rule body in oiFlushSnap.mjs, on its own exit (readExit.mjs)
  Object.freeze({ name: "oi_flush_snap", label: "Forced selling (or buying) is over and price turns back · quick exit", gen: oiFlushSnapEvents }),
  // docs/research/quiet-reclaim.md: level_reclaim_tight on BTC, ETH and SOL only, paper only
  Object.freeze({ name: "quiet_reclaim", label: "Quiet reclaim (BTC, ETH and SOL)", gen: quietReclaimEvents }),
  // docs/research/quiet-runner.md: the same signals on the runner exit (readExit.mjs), one strategy per coin, paper only
  Object.freeze({ name: "quiet_runner_btc", label: "Quiet runner BTC (half off at 2R, the rest to 5R)", gen: quietRunnerBtcEvents }),
  Object.freeze({ name: "quiet_runner_eth", label: "Quiet runner ETH (half off at 2R, the rest to 5R)", gen: quietRunnerEthEvents }),
  Object.freeze({ name: "quiet_runner_sol", label: "Quiet runner SOL (half off at 2R, the rest to 5R)", gen: quietRunnerSolEvents }),
  // docs/research/slow-trend.md: the daily trend on its own exit (readExit.mjs), one strategy per coin, paper only
  Object.freeze({ name: "slow_trend_btc", label: "Slow trend BTC (daily 28, 60 and 120 day majority)", gen: slowTrendBtcEvents }),
  Object.freeze({ name: "slow_trend_eth", label: "Slow trend ETH (daily 28, 60 and 120 day majority)", gen: slowTrendEthEvents }),
  Object.freeze({ name: "slow_trend_sol", label: "Slow trend SOL (daily 28, 60 and 120 day majority)", gen: slowTrendSolEvents }),
]);
export const EXPLORER_GENS = Object.freeze(Object.fromEntries(EXPLORER_READS.map((r) => [r.name, r.gen])));
