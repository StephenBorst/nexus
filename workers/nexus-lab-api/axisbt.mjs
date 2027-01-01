// ── AXIS BACKTEST HARNESS — does a read actually PREDICT? ─────────────────────
// The scientist's rig for Sept-14: for each candidate axis, take every hour it fired a
// directional signal, measure the FORWARD price return over the next N hours (strictly
// future to the signal — no lookahead), and pool across coins for statistical power.
// Reports hit-rate + mean forward return (bps) per horizon, plus a walk-forward stability
// check (first half vs second half of the sample must agree in sign). A signal is only
// "PREDICTIVE" if it clears a minimum sample AND is positive AND stable — the same
// discipline that killed the naive dials (in-sample sweeps mislead; always walk-forward).
//
// Signal generators are pure (events from stored series, using only data ≤ the signal
// hour); the CVD + liq-flush ones REUSE the deployed classifiers so the backtest scores
// live behavior. Pure + tested. Fed entirely by the self-logged series (oi/cvd/sm/basis/
// liq:hist) — which is why it only becomes meaningful as that history matures (~Sept 14).
import { hourBucket, priceByHour, cvdSideForRow, smByHour, liqFlushEventsFromHist } from "../../app/lib/basisStack.mjs";
import { h4Atr14FracAt } from "../../app/lib/atr.mjs";
import { R_CONTRACT } from "../../app/lib/rContract.mjs";
import { walkTrend, withVotes } from "../../app/lib/slowTrend.mjs";
import { trailingPct, basisDeviationSeries, basisExtremeSeries } from "../../app/lib/basisFade.mjs";
import { AXIS_EXITS } from "../../app/lib/axisExits.mjs";
import { GRADED_EXIT, GRADED_CONTRACTS, gradedExitLevels, gradedContractOf, GRADED_EXIT_OOS_CUTOFF_MS } from "../../app/lib/gradedExit.mjs";
import { contractOfRead, exitKeyOfRead, hasOwnExit } from "../../app/lib/readExit.mjs";
import { fundingByHour, heldFundingByPart } from "../../app/lib/funding.mjs";
import { REGISTERED_READS, registeredMs } from "../../app/lib/readPipeline.mjs";
import { separateBetsBySide } from "../../app/lib/separateBets.mjs";
import { EXPLORER_READS } from "./explorerReads.mjs";
import { BASKET_COINS, BASKET_READS, basketContext } from "./relativeReversal.mjs";
import { BASIS_GROUP_READS, basisGroupContext } from "./basisRelativeFade.mjs";
import { XS_READS, xsContext } from "./xsRegimeMomo.mjs";
import { openPosition, stepExit, closedPnlPct, DEFAULT_FEE_BPS, BASELINE_RUNS, BASELINE_MIN_TRADES, baselineVerdict, mulberry32, tradesToSeparate } from "./backtest.mjs";

// hourBucket + the oi:hist price spine live in app/lib/basisStack.mjs (shared with the
// brain's basis×CVD gate); re-exported so existing importers keep working.
export { hourBucket, priceByHour };

// Forward return over `h` hours — NO LOOKAHEAD (outcome strictly after the signal).
export function forwardReturn(pmap, t, h) {
  const h0 = hourBucket(t), p0 = pmap.get(h0), p1 = pmap.get(h0 + h);
  if (!(p0 > 0) || !(p1 > 0)) return null;
  return (p1 - p0) / p0;
}

// P&L of a directional call given the forward return.
export function callPnl(fwdRet, side) { return side === "SHORT" ? -fwdRet : fwdRet; }

// DRIFT BASELINE — what a plain long on this coin made over h hours, averaged over EVERY
// recorded hour (not just the hours a signal fired). A read that only buys in a rising window
// looks good for a reason that has nothing to do with the read; subtracting the coin's own
// drift (a short's baseline = −drift) leaves the part the SIGNAL earned. Same forwardReturn
// as the events, same pmap, so the two can't disagree on what "the move" was. Fraction units.
export function coinDrift(pmap, h) {
  let sum = 0, n = 0;
  // pmap keys are ALREADY hour buckets — don't pass them back through forwardReturn (it re-buckets
  // a timestamp; hourBucket(hourBucket(t)) = 0, which silently emptied the baseline — test caught it).
  for (const [h0, p0] of pmap) { const p1 = pmap.get(h0 + h); if (p0 > 0 && p1 > 0) { sum += (p1 - p0) / p0; n++; } }
  return n ? sum / n : null;
}

// ── Signal generators: (coinSet, priceByHourMap) → [{ t, side }] ──────────────
// coinSet = { coin, oiHist, cvdHist, smHist, candleHist, basisHist, liqHist }.

// Fade the crowd: at each hour with stretched funding, take the contrarian side.
export function fundingFadeEvents(cs, _pmap, { threshold = 0.0001 } = {}) {
  const ev = [];
  for (const p of cs.oiHist || []) {
    if (!p || !Number.isFinite(p.funding) || Math.abs(p.funding) < threshold) continue;
    ev.push({ t: p.t, side: p.funding > 0 ? "SHORT" : "LONG" });
  }
  return ev;
}

// CVD divergence: prior-1h price move vs concurrent aggressor flow (reuses the classifier).
export function cvdDivergenceEvents(cs, pmap) {
  const ev = [];
  for (const c of cs.cvdHist || []) {
    if (!c) continue;
    const sig = cvdSideForRow(c, pmap); // shared with the brain's live basis×CVD gate
    if (sig) ev.push({ t: c.t, side: sig.side });
  }
  return ev;
}

// Smart lean by hour (from sm:hist {t, side}) — smByHour lives in app/lib/basisStack.mjs,
// shared with the brain's live basis×smart gate.

// The "one open door": the funding fade CONDITIONED on smart money agreeing.
export function smartFadeEvents(cs, _pmap, { threshold = 0.0001 } = {}) {
  const sm = smByHour(cs.smHist);
  const ev = [];
  for (const p of cs.oiHist || []) {
    if (!p || !Number.isFinite(p.funding) || Math.abs(p.funding) < threshold) continue;
    const fade = p.funding > 0 ? "SHORT" : "LONG";
    if (sm.get(hourBucket(p.t)) === fade) ev.push({ t: p.t, side: fade });
  }
  return ev;
}

// Baseline for comparison: just follow the smart-money lean.
export function smartFollowEvents(cs) {
  return (cs.smHist || []).filter((s) => s && (s.side === "LONG" || s.side === "SHORT")).map((s) => ({ t: s.t, side: s.side }));
}

// ── Spot-perp BASIS extreme fade (basis:hist {t, basisPct}) ───────────────────
// The perp's premium/discount to spot is INSTANTANEOUS leverage froth (vs funding's
// periodic rate) — the pre-registered "standout lead" (54% win, 12d in-sample). Fade the
// EXTREME: an outlier PREMIUM = crowded longs → SHORT; an outlier DISCOUNT = crowded
// shorts → LONG. "Extreme" = the coin's OWN trailing p90 of |basis| over `window` hours
// ending strictly BEFORE the event (no lookahead), so it adapts per-coin/regime instead of
// a fixed cutoff. Graded on the same frozen R contract as every other axis.
// trailingPct + the basis-extreme rule now live in app/lib/basisFade.mjs so the LIVE
// agent signal and this GRADED read are the same code. Re-exported: public API unchanged.
export { trailingPct };
// basis_extreme and its three stacks (× smart, × liq, × cvd) all start from these events on the same coin: run once per
// coin set and parameters within a build (the cache below), the rows are never mutated by the stacks (they filter).
const _basisRuns = new WeakMap();
function basisRunOnce(store, cs, cfg, run) {
  if (!BUILD_CACHES) return run();
  const src = Array.isArray(cs.basisHist) ? cs.basisHist : cs; // keyed on the series itself (+ its length below)
  let byCs = store.get(src);
  if (!byCs) { byCs = new Map(); store.set(src, byCs); }
  const k = `${(cs.basisHist || []).length}|${cfg.window}|${cfg.minWarmup}|${cfg.pct}`;
  if (!byCs.has(k)) byCs.set(k, run());
  return byCs.get(k);
}
export function basisExtremeEvents(cs, _pmap, { window = 168, minWarmup = 48, pct = 0.9 } = {}) {
  if (!cs || typeof cs !== "object") return basisExtremeEventsRun(cs, window, minWarmup, pct);
  return basisRunOnce(_basisRuns, cs, { window, minWarmup, pct }, () => basisExtremeEventsRun(cs, window, minWarmup, pct)).slice();
}
function basisExtremeEventsRun(cs, window, minWarmup, pct) {
  const rows = (cs.basisHist || []).filter((b) => b && Number.isFinite(b.basisPct)).sort((a, b) => (a.t || 0) - (b.t || 0));
  // basisExtremeSide at every row on the `window` rows strictly before it (premium→SHORT, discount→LONG), by a sliding
  // sorted window (app/lib/basisFade.mjs basisExtremeSeries; equal to the per-row loop, test-pinned).
  const sides = basisExtremeSeries(rows, { window, minWarmup, pct });
  const ev = [];
  for (let i = 0; i < rows.length; i++) if (sides[i]) ev.push({ t: rows[i].t, side: sides[i] });
  return ev;
}

// ── LIQUIDATION-FLUSH reversion (liq:hist {t, longMag, shortMag}) ─────────────
// A forced-liquidation cascade overshoots then reverts — the confluence search's single
// best timing gate (fading the funding crowd INTO a flush lifted win-rate 38.6%→49%).
// Graded standalone here: a DOWN flush (longs capitulating) = a washout low → LONG; an UP
// flush (shorts squeezed) = a blow-off high → SHORT. Reuses the LIVE classifyFlush (2.5×
// trailing-median spike) so the backtest scores deployed behavior; the trailing history is
// strictly PRIOR to the event bar (no lookahead). The continuation read (DOWN→SHORT) is the
// exact inverse — a one-line follow-up if this reverts negative.
export function liqFlushEvents(cs, _pmap, { minHist = 12 } = {}) {
  // Shared with the brain's live basis×liq-flush gate (app/lib/basisStack.mjs).
  return liqFlushEventsFromHist(cs.liqHist, { minHist });
}

// ── BASIS × conditioner CONFLUENCE (the Sept-14 stack) ────────────────────────
// basis_extreme is the first PREDICTIVE axis, but modest (+0.07R) and lumpy (maxDdR 42). The
// method that got us here = STACK orthogonal tools: take the basis fade ONLY when a second,
// harder-to-arb read AGREES on the same side at that hour. Each conditioner's side is read
// no-lookahead (the SAME series/classifiers as its standalone axis) and intersected with the
// basis event at the SAME hour; the forward outcome is still strictly future. Rare
// intersections → small n → the scorecard flags INSUFFICIENT honestly (confluence is meant to
// be selective). Keep only the conditioners that LIFT stability/expectancy over standalone basis.
function liqFlushSideByHour(cs) {
  const m = new Map();
  for (const e of liqFlushEvents(cs)) m.set(hourBucket(e.t), e.side); // DOWN→LONG / UP→SHORT (revert)
  return m;
}
function cvdSideByHour(cs, pmap) {
  const m = new Map();
  for (const e of cvdDivergenceEvents(cs, pmap)) m.set(hourBucket(e.t), e.side);
  return m;
}
// Take each basis extreme ONLY when `sideByHour` gives the SAME side at that hour.
export function basisConfluenceEvents(cs, pmap, sideByHour) {
  const cond = sideByHour instanceof Map ? sideByHour : new Map();
  return basisExtremeEvents(cs).filter((e) => cond.get(hourBucket(e.t)) === e.side);
}
export function basisXsmartEvents(cs, pmap) { return basisConfluenceEvents(cs, pmap, smByHour(cs.smHist)); }
export function basisXliqEvents(cs, pmap) { return basisConfluenceEvents(cs, pmap, liqFlushSideByHour(cs)); }
export function basisXcvdEvents(cs, pmap) { return basisConfluenceEvents(cs, pmap, cvdSideByHour(cs, pmap)); }

// ── TWO-SIDED basis (vs the trailing mean, not zero) — see basisDeviationSide ──
// Graded BESIDE basis_extreme so the two can be compared on the same data. No preset trades it.
const _basisDevRuns = new WeakMap();
export function basisDevEvents(cs, _pmap, { window = 168, minWarmup = 48, pct = 0.9 } = {}) {
  if (!cs || typeof cs !== "object") return basisDevEventsRun(cs, window, minWarmup, pct);
  return basisRunOnce(_basisDevRuns, cs, { window, minWarmup, pct }, () => basisDevEventsRun(cs, window, minWarmup, pct)).slice();
}
function basisDevEventsRun(cs, window, minWarmup, pct) {
  const rows = (cs.basisHist || []).filter((b) => b && Number.isFinite(b.basisPct)).sort((a, b) => (a.t || 0) - (b.t || 0));
  // basisDeviationSide at every row on the `window` rows strictly before it, picked by order statistic instead of a sort
  // per row (app/lib/basisFade.mjs basisDeviationSeries; equal to the per-row loop, test-pinned).
  const sides = basisDeviationSeries(rows, { window, minWarmup, pct });
  const ev = [];
  for (let i = 0; i < rows.length; i++) if (sides[i]) ev.push({ t: rows[i].t, side: sides[i] });
  return ev;
}
export function basisDevXcvdEvents(cs, pmap) {
  const cond = cvdSideByHour(cs, pmap);
  return basisDevEvents(cs).filter((e) => cond.get(hourBucket(e.t)) === e.side);
}

// ── RSI momentum-cooldown continuation (Stoic's H4 study, done rigorously) ────
// Moved unchanged to app/lib/rsiReset.mjs (2026-11-19) so the brain can run rsi_reset_deep on paper with the same
// rule (house paper runs); re-exported here for the scoreboard and its tests. rsiReset.test.mjs pins it.
export { ema, rsi, rsiResetEvents, rsiResetDeepEvents } from "../../app/lib/rsiReset.mjs";
import { ema, rsi, rsiResetEvents, rsiResetDeepEvents } from "../../app/lib/rsiReset.mjs";

// Build caches (2026-11-21, speed; identical output): see "One build, many passes" below.
let BUILD_CACHES = true;
/** Tests only (axisbt.memo.test.mjs): run the build with every cache off, the old path, to compare byte for byte. */
export function _setBuildCaches(on) { BUILD_CACHES = !!on; }

// ── Grok's map: REGIME gate + RELATIVE STRENGTH (the universe) ────────────────
// "The map is the product; RSI is optional seasoning." Continuation events should only
// fire in a real uptrend, and only on the strong horses. These are the conditioning
// layers to run the A/B/C/D isolation (all → +regime → +RS → +value) on Sept 14.

// trend_up AT bar i, no lookahead: price > EMA50 AND a positive `slope`-bar slope.
export function slopeUp(closes, i, slope = 20) {
  if (i < slope) return false;
  return closes[i] > closes[i - slope];
}
// Relative strength of a coin vs BTC over the aligned window = its return minus BTC's
// (residual). >0 = outperforming BTC (a "fast horse"). Aligns by hour, needs overlap.
export function relStrength(coinSeries, btcSeries, { minSamples = 24 } = {}) {
  const hour = (t) => Math.round(Number(t) / 3600000);
  const cm = new Map(), bm = new Map();
  for (const p of coinSeries || []) if (p && Number.isFinite(p.price) && p.price > 0) cm.set(hour(p.t), p.price);
  for (const p of btcSeries || []) if (p && Number.isFinite(p.price) && p.price > 0) bm.set(hour(p.t), p.price);
  const hrs = [...cm.keys()].filter((h) => bm.has(h)).sort((a, b) => a - b);
  if (hrs.length < minSamples) return null;
  const c0 = cm.get(hrs[0]), c1 = cm.get(hrs[hrs.length - 1]);
  const b0 = bm.get(hrs[0]), b1 = bm.get(hrs[hrs.length - 1]);
  if (!(c0 > 0 && b0 > 0)) return null;
  return Math.round((((c1 - c0) / c0) - ((b1 - b0) / b0)) * 1000) / 1000; // residual return
}

// RSI reset held + REGIME gate (trend_up = price>EMA50 AND 20-bar slope up). Grok's "B".
export function rsiResetTrendEvents(cs, _pmap, opts = {}) {
  const { emaPeriod = 50, rsiPeriod = 14, floorMin = 45, floorMax = 68, slope = 20 } = opts;
  const rows = (cs.oiHist || []).filter((p) => p && Number.isFinite(p.price) && p.price > 0).sort((a, b) => (a.t || 0) - (b.t || 0));
  if (rows.length < emaPeriod + rsiPeriod + slope + 5) return [];
  const closes = rows.map((r) => r.price);
  const e = ema(closes, emaPeriod), r = rsi(closes, rsiPeriod);
  const ev = [];
  for (let i = 2; i < rows.length - 1; i++) {
    const a = r[i - 2], b = r[i - 1], c = r[i];
    if (a == null || b == null || c == null) continue;
    if (!(a > b && c > b) || !(b >= floorMin && b <= floorMax)) continue;
    if (!(closes[i] > e[i]) || !slopeUp(closes, i, slope)) continue; // regime: EMA50 + slope up
    ev.push({ t: rows[i].t, side: "LONG" });
  }
  return ev;
}

// ── Grok's D0/D1: RS + VALUE pullback in a regime, with the BTC hard-veto ─────
// The filter stack: universe (RS>0 vs BTC, computed BEFORE the event) → regime (price >
// EMA50 AND > a value anchor) → BTC gate (a HARD VETO — if BTC is bleeding, no alt
// continuation prints) → value tag (a pullback that's within k×vol of the value anchor).
// RSI is optional seasoning layered ON TOP (D1). ⚠️ oi:hist has no volume/OHLC, so the
// "weekly VWAP" is an SMA value anchor and "ATR" is close-to-close vol — labeled proxies;
// logging real candles is the upgrade. No lookahead: every input ends at the event bar.
export function sma(closes, period, i) {
  if (i < period - 1) return null;
  let s = 0; for (let k = i - period + 1; k <= i; k++) s += closes[k];
  return s / period;
}
export function volProxy(closes, period, i) {
  if (i < period) return null;
  let s = 0; for (let k = i - period + 1; k <= i; k++) s += Math.abs(closes[k] - closes[k - 1]);
  return s / period; // mean absolute close-to-close move ≈ an ATR proxy
}
// BTC regime map (hour → {price, ema}) so an alt event can veto on BTC bleed at its own time.
export function btcRegimeByHour(btcSeries, emaPeriod = 50) {
  const rows = (btcSeries || []).filter((p) => p && Number.isFinite(p.price) && p.price > 0).sort((a, b) => (a.t || 0) - (b.t || 0));
  const closes = rows.map((r) => r.price), e = ema(closes, emaPeriod), m = new Map();
  for (let i = emaPeriod; i < rows.length; i++) m.set(hourBucket(rows[i].t), { price: closes[i], ema: e[i], bleed: closes[i] < e[i] });
  return m;
}
export function rsValuePullbackEvents(cs, _pmap, ctx = {}, opts = {}) {
  const { emaPeriod = 50, anchorPeriod = 168, volPeriod = 24, rsLookback = 168, tagK = 1.0, rsi45 = false } = opts;
  const btcMap = ctx.btcMap, btcPrice = ctx.btcPrice; // hour→regime, hour→price
  const rows = (cs.oiHist || []).filter((p) => p && Number.isFinite(p.price) && p.price > 0).sort((a, b) => (a.t || 0) - (b.t || 0));
  if (!btcMap || !btcPrice || rows.length < Math.max(anchorPeriod, rsLookback) + 5) return [];
  const closes = rows.map((r) => r.price), e = ema(closes, emaPeriod);
  const r14 = rsi45 ? rsi(closes, 14) : null;
  const ev = [];
  for (let i = 2; i < rows.length - 1; i++) {
    const anchor = sma(closes, anchorPeriod, i), vol = volProxy(closes, volPeriod, i);
    if (anchor == null || vol == null || e[i] == null) continue;
    // regime: above EMA50 AND above the value anchor (Grok: not one or the other)
    if (!(closes[i] > e[i] && closes[i] > anchor)) continue;
    // BTC hard veto — no alt continuation while BTC bleeds (or its regime is unknown)
    const hourI = hourBucket(rows[i].t), br = btcMap.get(hourI);
    if (!br || br.bleed) continue;
    // RS BEFORE the event — residual vs BTC over the lookback ending at i
    const bNow = btcPrice.get(hourI), bThen = btcPrice.get(hourI - rsLookback);
    if (!(bNow > 0 && bThen > 0) || i - rsLookback < 0) continue;
    const rs = ((closes[i] - closes[i - rsLookback]) / closes[i - rsLookback]) - ((bNow - bThen) / bThen);
    if (!(rs > 0)) continue; // outperforming BTC
    // value tag — a pullback sitting within k×vol of the value anchor
    if (!(Math.abs(closes[i] - anchor) <= tagK * vol * 6)) continue;
    // optional RSI seasoning (D1): the reset held the 45+ shelf
    if (rsi45) { const b = r14[i]; if (b == null || b < 45) continue; }
    ev.push({ t: rows[i].t, side: "LONG", rs }); // rs (residual vs BTC) from closes → per-event rs_quartile
  }
  return ev;
}
export function rsValuePullbackRsiEvents(cs, pmap, ctx, opts = {}) { return rsValuePullbackEvents(cs, pmap, ctx, { ...opts, rsi45: true }); }

// ── Roadmap #1: REAL candle inputs (candle:hist {t,o,h,l,c,v}) ─────────────────
// The proxies above (SMA weekly-VWAP, close-to-close volProxy) exist only because
// oi:hist carried no OHLC/volume. With candles now logged, compute the REAL weekly
// VWAP and true ATR — same filter stack, better inputs. Keyed by hour so they align
// to the oi price spine; no lookahead (every window ends AT the event bar).
export function candlesByHour(candleHist) {
  const m = new Map();
  for (const c of candleHist || []) {
    if (!c || !Number.isFinite(c.c) || !(c.c > 0)) continue;
    m.set(hourBucket(c.t), c);
  }
  return m;
}
// Volume-weighted typical price over the `period` hours ending at `hour` (inclusive).
// Needs ≥60% of the window present and non-zero volume; else null (caller falls back).
export function vwapAt(cbh, hour, period) {
  let pv = 0, vv = 0, n = 0;
  for (let h = hour - period + 1; h <= hour; h++) {
    const c = cbh.get(h); if (!c) continue;
    const typ = (c.h + c.l + c.c) / 3, v = Number.isFinite(c.v) ? c.v : 0;
    pv += typ * v; vv += v; n++;
  }
  if (n < period * 0.6 || !(vv > 0)) return null;
  return pv / vv;
}
// True ATR as a FRACTION of the last close over `period` hours ending at `hour`. Same
// TR = max(range, |h−prevClose|, |l−prevClose|) as the live atrPct gate. null if thin.
export function atrPctAt(cbh, hour, period) {
  const win = [];
  for (let h = hour - period; h <= hour; h++) { const c = cbh.get(h); if (c) win.push(c); }
  if (win.length < Math.max(4, period * 0.6)) return null;
  let trSum = 0, cnt = 0;
  for (let k = 1; k < win.length; k++) {
    const tr = Math.max(win[k].h - win[k].l, Math.abs(win[k].h - win[k - 1].c), Math.abs(win[k].l - win[k - 1].c));
    if (Number.isFinite(tr)) { trSum += tr; cnt++; }
  }
  const last = win[win.length - 1].c;
  return cnt && last > 0 ? trSum / cnt / last : null;
}

// H4 ATR-14 fraction ending at `hour`, off candle:hist — the SAME object the Lab's live stop
// uses (app/lib/atr.mjs), so gradeEventR places its synthetic stop/TP at exactly the distance
// BUILD IT would have shown that hour. candle:hist stores t in ms → normalize to seconds for
// the shared fn. Needs ~60h (15 H4 bars) of candles before `hour`; null until then (same
// INSUFFICIENT-by-design posture as the rest of the candle path).
// The same coin and hour is asked for many times in one build (every read's events, the random baseline, the graded
// exit): answered once per candle map (2026-11-21, speed; a candle map is never changed after it's built).
const _atrAt = new WeakMap();
export function atrPctH4At(cbh, hour, lookbackH = 80) {
  if (!BUILD_CACHES || !cbh || typeof cbh !== "object") return atrPctH4AtRun(cbh, hour, lookbackH);
  let m = _atrAt.get(cbh);
  if (!m) { m = new Map(); _atrAt.set(cbh, m); }
  const k = `${hour}|${lookbackH}|${cbh.size}`;
  if (!m.has(k)) m.set(k, atrPctH4AtRun(cbh, hour, lookbackH));
  return m.get(k);
}
function atrPctH4AtRun(cbh, hour, lookbackH) {
  return h4Atr14FracAt(cbh, hour, lookbackH);
}

// ── Roadmap #2: FUTURES-VOLUME ROTATION as a regime input to the BTC veto ──────
// Is capital rotating INTO this coin vs BTC? Compare recent-half vs prior-half mean
// hourly volume over `lookback` hours ending at `hour` (no lookahead). The alt's volume
// must be GROWING faster than BTC's — a rotation-in regime that historically precedes
// alt continuation. Feeds the BTC veto (bleed OR no-rotation → veto). null-safe.
export function volGrowth(cbh, hour, lookback) {
  const half = Math.floor(lookback / 2);
  let recent = 0, rn = 0, prior = 0, pn = 0;
  for (let h = hour - lookback + 1; h <= hour; h++) {
    const c = cbh.get(h); if (!c || !Number.isFinite(c.v)) continue;
    if (h > hour - half) { recent += c.v; rn++; } else { prior += c.v; pn++; }
  }
  if (rn < half * 0.5 || pn < half * 0.5 || !(prior > 0)) return null;
  const rMean = recent / rn, pMean = prior / pn;
  return pMean > 0 ? (rMean - pMean) / pMean : null; // fractional volume growth
}
export function volumeRotatesInto(coinCbh, btcCbh, hour, lookback = 48) {
  const cg = volGrowth(coinCbh, hour, lookback), bg = volGrowth(btcCbh, hour, lookback);
  if (cg == null || bg == null) return false; // thin data → don't claim rotation
  return cg > bg; // alt volume growing faster than BTC's = rotation in
}

// The DEEPEST available hourly price series for a coin, as [{t, price}] — prefers candle:hist
// closes (backfilled ~90d from tv/history) over oi:hist (still shallow). This is what turns the
// candle axes on with candle DEPTH rather than oi maturity: "candle:hist depth → D0_candle on".
export function priceSeries(cs) {
  const fromCandle = (cs?.candleHist || []).filter((c) => c && Number.isFinite(c.c) && c.c > 0).map((c) => ({ t: c.t, price: c.c }));
  const fromOi = (cs?.oiHist || []).filter((p) => p && Number.isFinite(p.price) && p.price > 0).map((p) => ({ t: p.t, price: p.price }));
  return (fromCandle.length >= fromOi.length ? fromCandle : fromOi).sort((a, b) => (a.t || 0) - (b.t || 0));
}

// D0c / D2: the RS + value pullback stack, but on REAL candle inputs (weekly VWAP anchor,
// true ATR value-tag band), with the BTC hard-veto optionally EXTENDED by the volume-
// rotation gate (requireRotation). Returns [] when candles aren't logged yet → the axis
// reads INSUFFICIENT until the series matures (~Sept 14), by design.
export function rsValuePullbackCandleEvents(cs, _pmap, ctx = {}, opts = {}) {
  const { emaPeriod = 50, anchorPeriod = 168, atrPeriod = 24, rsLookback = 168, tagK = 2, rsi45 = false, requireRotation = false, rotLookback = 48 } = opts;
  const btcMap = ctx.btcMap, btcPrice = ctx.btcPrice, btcCbh = ctx.btcCandles;
  const cbh = candlesByHour(cs.candleHist);
  const rows = priceSeries(cs); // deepest series — candle closes (backfilled) preferred over oiHist
  if (!cbh.size || !btcMap || !btcPrice || rows.length < Math.max(anchorPeriod, rsLookback) + 5) return [];
  const closes = rows.map((r) => r.price), e = ema(closes, emaPeriod);
  const r14 = rsi45 ? rsi(closes, 14) : null;
  const ev = [];
  for (let i = 2; i < rows.length - 1; i++) {
    const hourI = hourBucket(rows[i].t);
    const anchor = vwapAt(cbh, hourI, anchorPeriod);   // REAL weekly VWAP
    const atr = atrPctAt(cbh, hourI, atrPeriod);        // REAL ATR (fraction of price)
    if (anchor == null || atr == null || e[i] == null) continue;
    if (!(closes[i] > e[i] && closes[i] > anchor)) continue;            // regime: EMA50 + value anchor
    const br = btcMap.get(hourI);
    if (!br || br.bleed) continue;                                       // BTC hard veto (price bleed)
    if (requireRotation) {                                              // …extended by volume rotation
      if (!btcCbh || !volumeRotatesInto(cbh, btcCbh, hourI, rotLookback)) continue;
    }
    const bNow = btcPrice.get(hourI), bThen = btcPrice.get(hourI - rsLookback);
    if (!(bNow > 0 && bThen > 0) || i - rsLookback < 0) continue;
    const rs = ((closes[i] - closes[i - rsLookback]) / closes[i - rsLookback]) - ((bNow - bThen) / bThen);
    if (!(rs > 0)) continue;                                            // outperforming BTC (RS before the event)
    if (!(Math.abs(closes[i] - anchor) <= tagK * atr * closes[i])) continue; // value tag: within tagK ATRs of VWAP
    if (rsi45) { const b = r14[i]; if (b == null || b < 45) continue; }
    ev.push({ t: rows[i].t, side: "LONG", rs }); // rs (residual vs BTC) from closes → per-event rs_quartile
  }
  return ev;
}
export function rsValuePullbackRotationEvents(cs, pmap, ctx, opts = {}) { return rsValuePullbackCandleEvents(cs, pmap, ctx, { ...opts, requireRotation: true }); }
// D1_candle = D0_candle + the RSI≥45 filter — the ONLY difference from D0_candle, so the
// A/B ablation is valid (same entry/stop/tp/time-stop, frozen in gradeEventR).
export function rsValuePullbackCandleRsiEvents(cs, pmap, ctx, opts = {}) { return rsValuePullbackCandleEvents(cs, pmap, ctx, { ...opts, rsi45: true }); }

// ── Scoring: pool events across coins, aggregate forward P&L per horizon ──────
function agg(arr) {
  if (!arr.length) return { samples: 0, hitRate: 0, meanBps: 0 };
  const wins = arr.reduce((n, x) => n + (x > 0 ? 1 : 0), 0);
  const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
  return { samples: arr.length, hitRate: Math.round((wins / arr.length) * 100), meanBps: Math.round(mean * 100000) / 10 };
}

// ── THESIS-IN-R grading (Grok #2) — the ONE grader, at the harness ────────────
// Forward-bps answers "did price drift our way?" — a DIFFERENT object than the R-graded
// thesis record (gradeCall) that Catalyst + human calls use. To grade all producers on ONE
// scale for Sept-14, grade each harness event in R: first-touch TP vs SL with a stop = 1.2×
// true ATR (Grok's spec), target = rMultiple × risk — identical first-touch logic to gradeCall
// (same-bar both = loss, conservative). Timeout = mark-to-market R at the last close. Needs
// candle highs/lows → null until candle:hist matures (INSUFFICIENT by design, same as D0/D2).
// ⚠️ FROZEN CONTRACT (Grok) — do NOT vary these or the D0/D1 ablation dies: stop = 1.2× ATR
// (never tighter), tp = 1.5R, time-stop = 168h (7d), same-bar TP+SL = loss, time-stop / no
// touch = 0 (flat — credit NO unrealized drift). Outcomes are exactly +tp_R, −1, or 0.
// The ruler is H4 ATR-14 (the ONE shared ATR); the multiples are frozen. Changing the ruler,
// not the multiples: 1.2× ATR stop, 1.5R target, 7d hold — the SAME contract BUILD IT applies.
// No atrPeriod knob — H4 ATR-14 has a fixed period (that's the point: one number, no wrappers).
// The frozen object now lives in ONE module (app/lib/rContract.mjs); imported above and
// re-exported here so axisbt's public surface is unchanged. Do NOT vary the values.
export { R_CONTRACT };
export function gradeEventR(cbh, eventHour, side, entry, opts = R_CONTRACT) {
  const { atrMult, rMultiple, maxHoldH } = { ...R_CONTRACT, ...opts };
  if (!cbh || !cbh.size || !(entry > 0)) return null;
  // Only a contract that closes when the trend turns (rContract.mjs R_CONTRACT_TREND) is scored at the real result of a trade
  // closed by the clock. Every other contract takes the path below, unchanged: its time stop is 0.
  if (opts.turn === true) return walkTrend(cbh, eventHour, side, entry, opts)?.r ?? null;
  const atrFrac = atrPctH4At(cbh, eventHour);
  if (atrFrac == null || !(atrFrac > 0)) return null;
  const risk = entry * atrFrac * atrMult;
  if (!(risk > 0)) return null;
  const long = side === "LONG";
  if (opts.halfAtR > 0) return walkRunner(cbh, eventHour, long, entry, risk, opts).r;
  const stop = long ? entry - risk : entry + risk;
  const target = long ? entry + rMultiple * risk : entry - rMultiple * risk;
  for (let h = eventHour + 1; h <= eventHour + maxHoldH; h++) {
    const c = cbh.get(h); if (!c) continue;
    if (long) {
      const tp = c.h >= target, sl = c.l <= stop;
      if (tp && sl) return -1;      // same-bar both → loss (conservative, matches gradeCall)
      if (tp) return rMultiple;
      if (sl) return -1;
    } else {
      const tp = c.l <= target, sl = c.h >= stop;
      if (tp && sl) return -1;
      if (tp) return rMultiple;
      if (sl) return -1;
    }
  }
  return 0; // time-stop / no touch → flat, credit no unrealized drift (frozen contract)
}
// The runner contract (rContract.mjs R_CONTRACT_RUNNER) on the same frozen terms: half closes at halfAtR and the stop moves to
// the entry, the rest closes at rMultiple. Outcomes are −1, ½·halfAtR (the rest back at the entry, or out of time) or
// ½·halfAtR + ½·rMultiple, and 0 when neither level was touched. An hourly bar hides its own order, so: stop and first target
// in one bar = a loss; the break-even stop counts from the NEXT bar; break-even and last target in one bar = break-even.
// `done` = the trade is over on the recorded bars (half off with the rest still open is not).
function walkRunner(cbh, eventHour, long, entry, risk, { rMultiple, maxHoldH, halfAtR }) {
  const px = (r) => (long ? entry + r * risk : entry - r * risk);
  const stop = px(-1), first = px(halfAtR), last = px(rMultiple), half = halfAtR / 2, full = half + rMultiple / 2;
  let off = false;
  for (let h = eventHour + 1; h <= eventHour + maxHoldH; h++) {
    const c = cbh.get(h); if (!c) continue;
    const fav = long ? c.h : c.l, adv = long ? c.l : c.h;
    const up = (level) => (long ? fav >= level : fav <= level), down = (level) => (long ? adv <= level : adv >= level);
    if (!off) {
      if (down(stop)) return { r: -1, done: true };
      if (!up(first)) continue;
      if (up(last)) return { r: full, done: true };
      off = true;
    } else if (down(entry)) return { r: half, done: true };
    else if (up(last)) return { r: full, done: true };
  }
  return { r: off ? half : 0, done: false };
}
// ── EXIT-MATCHED grading — the read, traded through a PRESET's own exit ──────────
// The horizons above answer "where was price N hours later?" and the R contract grades a
// frozen 1.5R/168h exit. Neither is what a preset trades. This walks the SAME hourly
// candles through the backtest's stepExit (→ the exec's evaluateExit): tp% / sl% /
// maxHoldHours, adverse-extreme-first inside a bar (same-bar stop + target = stop), the
// timeout closing on the bar where the hold is reached. Entry = the price-spine price at
// the event hour (the same entry the horizons and R use). Right-censored: a trade that has
// not exited by the end of the logged candles (or across a data gap past the hold + grace)
// returns null — it is left out, never credited.
export const EXIT_GRACE_H = 6;
// An exit with `exitContract: GRADED_EXIT` sizes its stop/target per trade from the coin's H4 ATR-14
// at the event hour (app/lib/gradedExit.mjs — the rule the agent's paper entries use), instead of
// fixed percentages. No ATR (thin candles, insane value) ⇒ null: the agent would sit that one out.
export function gradeEventExit(cbh, eventHour, side, entry, exit) {
  if (!cbh || !cbh.size || !(entry > 0) || !exit) return null;
  const config = { tpPercent: exit.tpPercent, slPercent: exit.slPercent, maxHoldHours: exit.maxHoldHours, ...(exit.exitContract ? { exitContract: exit.exitContract } : {}) };
  let lvl = null;
  // The house contract, or the wide stop (R_CONTRACT_WIDE, the paper test): the same ruler, its own multiple.
  const contract = gradedContractOf(exit);
  if (contract?.turn === true) {
    const t = walkTrend(cbh, eventHour, side, entry, { ...contract, voteOf: exit.voteOf });
    return t?.done ? { pnlPct: t.r * t.slPercent, reason: t.reason, holdH: t.h - eventHour, slPercent: t.slPercent } : null;
  }
  if (contract) {
    lvl = gradedExitLevels(atrPctH4At(cbh, eventHour), contract);
    if (!lvl) return null;
  }
  const maxH = (Number(exit.maxHoldHours) > 0 ? Number(exit.maxHoldHours) : R_CONTRACT.maxHoldH) + EXIT_GRACE_H;
  const pos = openPosition(config, side, entry, eventHour * 3600, lvl);
  let partH = null; // the hour half came off (the runner contract only)
  for (let h = eventHour + 1; h <= eventHour + maxH; h++) {
    const c = cbh.get(h); if (!c || !Number.isFinite(c.h) || !Number.isFinite(c.l)) continue;
    const hit = stepExit(pos, c, (h - eventHour) * 3600000, config);
    if (hit) return { pnlPct: closedPnlPct(pos, hit.px), reason: hit.reason, holdH: h - eventHour, slPercent: pos.state.slPercent, ...(partH ? { partH } : {}) };
    if (partH == null && pos.remaining < 1) partH = h - eventHour;
  }
  return null;
}
// The hold-horizon finding (12h preset exit graded NOISE while 24h graded PREDICTIVE) was
// made on data up to here. The 24h variant was CHOSEN from that data, so its in-sample grade
// flatters it by construction; `oos` counts only trades entered after this instant — the
// honest test of the choice.
export const EXIT_OOS_CUTOFF_MS = Date.parse("2026-09-25T04:00:00Z");
// Exit variants graded side by side for every preset-traded read. Display only — the presets
// and the running agent configs are untouched.
export const EXIT_VARIANTS = Object.freeze([
  Object.freeze({ key: "exit", override: {}, preset: true }),
  Object.freeze({ key: "exit24h", override: { maxHoldHours: 24 }, preset: false }),
]);

// Trades the agent could actually take: ONE position per market (the next entry needs the
// last one closed — same bar re-entry refused, as the backtest's cooldown), and only entries
// at least `windowH` hours before the end of that market's candles, so every variant compared
// sees the same entry window (a 24h trade near the end can't resolve yet; a 12h one could).
export function tradeableExitTrades(all, exit, windowH = Number(exit?.maxHoldHours) || 0) {
  const byMkt = new Map();
  for (const e of all || []) {
    const k = e.coin ?? e.cbh;
    if (!byMkt.has(k)) byMkt.set(k, []);
    byMkt.get(k).push(e);
  }
  const out = [];
  for (const evs of byMkt.values()) {
    const cbh = evs[0].cbh;
    if (!cbh || !cbh.size) continue;
    let lastH = -Infinity;
    for (const h of cbh.keys()) if (h > lastH) lastH = h;
    evs.sort((a, b) => a.t - b.t);
    // The trend exit closes at an hour's open and its strategy opens again at that same open, so that hour is free.
    const trend = gradedContractOf(exit)?.turn === true, cfg = trend ? withVotes({ ...exit, turn: true }, evs[0].coin, cbh) : exit;
    let busyThrough = -Infinity;
    for (const e of evs) {
      const h0 = hourBucket(e.t);
      if (h0 > lastH - windowH || (trend ? h0 < busyThrough : h0 <= busyThrough)) continue;
      const g = gradeEventExit(cbh, h0, e.side, e.pmap.get(h0), cfg);
      if (!g) continue;
      busyThrough = h0 + g.holdH;
      // Half that closed early stopped paying then.
      out.push({ t: e.t, side: e.side, ...g, fundingBps: e.fmap ? heldFundingByPart(e.fmap, h0, g.partH ? [[0.5, g.partH], [0.5, g.holdH]] : [[1, g.holdH]], e.side) : null });
    }
  }
  return out;
}

// Pool exit-graded trades → the same verdict discipline as the horizons, but on NET bps
// (round-trip taker fee deducted — the agent pays it; the horizons are gross).
export function scoreExit(all, exit, medT, minSamples, feeBps = DEFAULT_FEE_BPS, windowH = Number(exit?.maxHoldHours) || 0, oosCutoff = EXIT_OOS_CUTOFF_MS, { withFunding = false } = {}) {
  const feePct = (feeBps / 100) * 2;
  const net = [], fst = [], snd = [], oos = [], exits = { TP: 0, SL: 0, TIMEOUT: 0 };
  const fNet = [], fOos = [], fCost = [], fCostOos = [], fFee = [], fFeeOos = []; let fMissing = 0, fMissingOos = 0;
  const bySideNet = { LONG: [], SHORT: [] };
  let holdSum = 0, slSum = 0;
  for (const g of tradeableExitTrades(all, exit, windowH)) {
    slSum += Number(g.slPercent) || 0;
    const n = (g.pnlPct - feePct) / 100; // fraction, same unit agg() expects
    net.push(n); (g.t <= medT ? fst : snd).push(n);
    if (g.t > oosCutoff) oos.push(n);
    if (withFunding) {
      // The same trade, also net of the funding it paid while open (an estimate; see funding.mjs).
      if (g.fundingBps == null) { fMissing++; if (g.t > oosCutoff) fMissingOos++; }
      else {
        const nf = n - g.fundingBps / 10_000;
        fNet.push(nf); fCost.push(g.fundingBps); fFee.push(n);
        if (g.t > oosCutoff) { fOos.push(nf); fCostOos.push(g.fundingBps); fFeeOos.push(n); }
      }
    }
    if (bySideNet[g.side]) bySideNet[g.side].push(n);
    exits[g.reason] = (exits[g.reason] || 0) + 1;
    holdSum += g.holdH;
  }
  const a = agg(net), f = agg(fst), s = agg(snd), o = agg(oos);
  const stable = f.samples >= 5 && s.samples >= 5 && (f.meanBps > 0) === (s.meanBps > 0);
  let verdict = "INSUFFICIENT";
  if (a.samples >= minSamples) verdict = a.meanBps > 0 && stable ? "PREDICTIVE" : a.meanBps > 0 ? "PROMISING" : "NOISE";
  return {
    preset: exit.preset, tpPercent: exit.tpPercent, slPercent: exit.slPercent, maxHoldHours: exit.maxHoldHours, feeBps,
    samples: a.samples, hitRate: a.hitRate, netBps: a.meanBps, stable, verdict, exits,
    avgHoldH: a.samples ? Math.round((holdSum / a.samples) * 10) / 10 : 0,
    ...(exit.exitContract ? { exitContract: exit.exitContract, avgSlPercent: a.samples ? Math.round((slSum / a.samples) * 100) / 100 : 0 } : {}),
    oos: { since: new Date(oosCutoff).toISOString(), samples: o.samples, hitRate: o.hitRate, netBps: o.meanBps },
    bySide: sideSplit(bySideNet),
    ...(withFunding ? { funding: fundingLine(fNet, fCost, fFee, fMissing, fOos, fCostOos, fFeeOos, fMissingOos) } : {}),
  };
}

// "Net of funding": the graded exit's trades with the funding each paid while open also taken off
// (positive costBps = paid on average). INFORMATIONAL ONLY: the verdict, netBps and the
// pre-registered bar (docs/research/graded-exit-prereg.md: net of fees > 0 over 30 trades) are
// unchanged and never read this. A trade whose held hours aren't all covered by recorded funding
// is left out and counted in `missing` (never read as free). `feesNetBps` = the fee-net mean on the
// SAME covered trades: compare it with `netBps`, never the headline (a different set of trades).
const meanOf = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
function fundingLine(net, cost, fee, missing, oosNet, oosCost, oosFee, oosMissing) {
  const a = agg(net), o = agg(oosNet);
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    estimate: true,
    samples: a.samples, missing, feesNetBps: agg(fee).meanBps, netBps: a.meanBps, hitRate: a.hitRate, costBps: r1(meanOf(cost)),
    oos: { samples: o.samples, missing: oosMissing, feesNetBps: agg(oosFee).meanBps, netBps: o.meanBps, hitRate: o.hitRate, costBps: r1(meanOf(oosCost)) },
  };
}

// LONG vs SHORT, graded separately — "does it make money on its shorts, or do the longs carry
// it?" A read that only ever fires one side (basis_extreme on OKX's persistent discount) shows
// up here as SHORT: 0 instead of hiding inside a pooled number. Informational only.
function sideSplit(bySide) {
  const out = {};
  for (const s of ["LONG", "SHORT"]) { const a = agg(bySide[s] || []); out[s] = { samples: a.samples, hitRate: a.hitRate, meanBps: a.meanBps }; }
  return out;
}

// Every exit variant for a preset-traded read, on the SAME entry window (the longest hold).
export function scoreExitVariants(all, exit, medT, minSamples) {
  const out = {};
  if (!exit) { for (const v of EXIT_VARIANTS) out[v.key] = null; return out; }
  const variants = EXIT_VARIANTS.map((v) => ({ ...v, cfg: { ...exit, ...v.override } }));
  const windowH = Math.max(...variants.map((v) => Number(v.cfg.maxHoldHours) || 0));
  for (const v of variants) out[v.key] = { ...scoreExit(all, v.cfg, medT, minSamples, DEFAULT_FEE_BPS, windowH), presetExit: v.preset };
  return out;
}

// ── The GRADED EXIT, as the agent trades it ─────────────────────────────────────
// The R grade (gradeEventR) is the kinder grade: no fees, and a trade that touches neither level
// in 168h counts as 0R. The agent pays fees and closes at the market at 168h. `exitGraded` grades
// the SAME stop/target/hold the way the agent trades it — through stepExit (→ exec evaluateExit),
// net of the round-trip fee, a timeout closed at that bar's close, one position per market — so the
// paper wallet trading this exit has its own as-traded grade from day one (borst, 2026-10-15:
// "I don't want the early data on the kinder grade only"). Its own entry window (168h), so the
// 12h/24h lines are unchanged. `oos` = trades entered after the pre-registered cutoff
// (docs/research/graded-exit-prereg.md). Informational — the read's verdict is unchanged.
// Each graded-exit line's out-of-sample cutoff: basis_x_cvd's from its prereg (Oct 16), every
// pipeline read's from its own registration (app/lib/readPipeline.mjs) — never a shared date.
export const GRADED_EXIT_CUTOFFS = Object.freeze({
  basis_x_cvd: GRADED_EXIT_OOS_CUTOFF_MS,
  ...Object.fromEntries(REGISTERED_READS.filter((r) => r.gradedExit).map((r) => [r.axis, registeredMs(r)])),
});
export const GRADED_EXIT_AXES = Object.freeze(Object.keys(GRADED_EXIT_CUTOFFS));
export const GRADED_EXIT_SPEC = Object.freeze({ preset: "graded-exit", exitContract: GRADED_EXIT, maxHoldHours: R_CONTRACT.maxHoldH });
/** The as-traded exit of one graded contract, by its key. The house contract's is GRADED_EXIT_SPEC itself. */
const gradedSpecOf = (key) => (key === GRADED_EXIT ? GRADED_EXIT_SPEC : { preset: "graded-exit", exitContract: key, maxHoldHours: GRADED_CONTRACTS[key].maxHoldH });
export function scoreGradedExit(all, medT, minSamples, cutoffMs = GRADED_EXIT_OOS_CUTOFF_MS, exitKey = GRADED_EXIT) {
  const spec = gradedSpecOf(exitKey), c = GRADED_CONTRACTS[exitKey];
  const g = scoreExit(all, spec, medT, minSamples, DEFAULT_FEE_BPS, spec.maxHoldHours, cutoffMs, { withFunding: true });
  return { ...g, presetExit: false, atrMult: c.atrMult, rMultiple: c.rMultiple };
}

function aggR(arr) {
  if (!arr.length) return { samples: 0, hitRate: 0, meanR: 0 };
  const wins = arr.reduce((n, x) => n + (x > 0 ? 1 : 0), 0);
  const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
  return { samples: arr.length, hitRate: Math.round((wins / arr.length) * 100), meanR: Math.round(mean * 100) / 100 };
}

// ── RANDOM-ENTRY BASELINE, per signal and per side ───────────────────────────
// Every verdict above is graded against ZERO. In a window that rose, any long "predicts" and
// any short loses — which is exactly the pattern the per-side split showed on every two-sided
// read. This separates the two stories: did the SIGNAL pick good moments, or did the WINDOW do
// the work? Each graded event is replayed at a random hour, keeping everything else: the same
// market, the same side, the same frozen R contract, and the SAME WINDOW the read fired in.
//
// ⚠️ Window-matched on purpose. candle:hist is backfilled far deeper than the young series
// (cvd:hist, basis:hist), so a basis×CVD read can only fire in the last few weeks. Drawing its
// random entries from the whole candle history would compare it with a different market
// regime. Random hours come only from [first, last] hour the read actually fired.
//
// Same method, runs, seed and verdict ladder as the Lab backtest's randomEntryBaseline —
// baselineVerdict / mulberry32 / tradesToSeparate are imported from backtest.mjs, never copied.
// Informational: it does NOT change the read's verdict.
//
// Cost: a random entry's R depends only on (market, side, hour), never on the read — so the
// whole universe is graded ONCE per scorecard (buildRandomPools) and every replay of every
// read is a table lookup, instead of 300 × 168h first-touch walks per event.
export const RANDOM_BASELINE_SEED = 7;
export const mktKey = (cs, i) => cs?.coin ?? `#${i}`;

export function buildRandomPools(coinSets, contract = R_CONTRACT) {
  const pools = new Map();
  (coinSets || []).forEach((cs, i) => {
    const pmap = priceByHour(cs?.oiHist);
    if (pmap.size < 2) return;
    const cbh = candlesByHour(cs?.candleHist);
    if (!cbh.size) return;
    const L = { hs: [], rs: [] }, S = { hs: [], rs: [] }, own = withVotes(contract, cs.coin, cbh);
    for (const h of [...pmap.keys()].sort((a, b) => a - b)) {
      const px = pmap.get(h);
      if (!(px > 0)) continue;
      const rl = gradeEventR(cbh, h, "LONG", px, own); if (rl != null) { L.hs.push(h); L.rs.push(rl); }
      const rsh = gradeEventR(cbh, h, "SHORT", px, own); if (rsh != null) { S.hs.push(h); S.rs.push(rsh); }
    }
    pools.set(mktKey(cs, i), { LONG: L, SHORT: S });
  });
  return pools;
}

// First index with hs[i] >= x / first index with hs[i] > x (hs sorted ascending).
function lowerBound(hs, x) { let lo = 0, hi = hs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (hs[m] < x) lo = m + 1; else hi = m; } return lo; }
function upperBound(hs, x) { let lo = 0, hi = hs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (hs[m] <= x) lo = m + 1; else hi = m; } return lo; }

const r2 = (x) => Math.round(x * 100) / 100;

// One comparison: the real graded sample vs `runs` replays that redraw every event's hour.
function baselineOne(sample, runs, seed, minN) {
  const n = sample.length;
  if (n < minN) return { verdict: "TOO_FEW", n, minN, runs: 0 };
  let realSum = 0;
  for (const x of sample) realSum += x.r;
  const realMean = realSum / n;
  const rnd = mulberry32(seed); // fresh stream per comparison: LONG's result never depends on SHORT's draws
  const means = new Array(runs);
  for (let k = 0; k < runs; k++) {
    let sum = 0;
    for (const x of sample) sum += x.rs[x.lo + Math.floor(rnd() * (x.hi - x.lo))];
    means[k] = sum / n;
  }
  means.sort((a, b) => a - b);
  let below = 0, ties = 0;
  for (const m of means) { if (m < realMean) below++; else if (m === realMean) ties++; }
  const pctBeaten = Math.round(((below + ties / 2) / runs) * 1000) / 10;
  const q = (f) => means[Math.min(runs - 1, Math.max(0, Math.floor(f * (runs - 1))))];
  const need = tradesToSeparate(pctBeaten, n);
  return {
    verdict: baselineVerdict(pctBeaten), n, runs, pctBeaten,
    realMeanR: r2(realMean), randomMedianR: r2(q(0.5)), randomP5R: r2(q(0.05)), randomP95R: r2(q(0.95)),
    excessR: r2(realMean - q(0.5)),
    tradesNeeded: need, moreTradesNeeded: need == null ? null : Math.max(0, need - n),
  };
}

// `all` = scoreEvents' events ({ t, side, mkt, _r }); `pools` = buildRandomPools(coinSets).
export function randomEntryBaselineR(all, pools, { runs = BASELINE_RUNS, seed = RANDOM_BASELINE_SEED, minN = BASELINE_MIN_TRADES } = {}) {
  if (!pools || !(all || []).length) return null;
  let spanLo = Infinity, spanHi = -Infinity;
  for (const e of all) { const h = hourBucket(e.t); if (h < spanLo) spanLo = h; if (h > spanHi) spanHi = h; }
  const slices = new Map();
  const matched = [];
  for (const e of all) {
    if (e._r == null) continue;                       // not gradeable → not in the real sample either
    const pool = pools.get(e.mkt)?.[e.side];
    if (!pool || !pool.hs.length) continue;
    const key = `${e.mkt}|${e.side}`;
    let sl = slices.get(key);
    if (!sl) { sl = [lowerBound(pool.hs, spanLo), upperBound(pool.hs, spanHi)]; slices.set(key, sl); }
    if (sl[1] <= sl[0]) continue;                     // nothing to redraw from inside the window
    matched.push({ side: e.side, r: e._r, rs: pool.rs, lo: sl[0], hi: sl[1] });
  }
  return {
    metric: "R", runs, seed,
    window: { from: new Date(spanLo * 3600000).toISOString(), to: new Date(spanHi * 3600000).toISOString(), hours: spanHi - spanLo },
    pooled: baselineOne(matched, runs, seed, minN),
    bySide: {
      LONG: baselineOne(matched.filter((x) => x.side === "LONG"), runs, seed, minN),
      SHORT: baselineOne(matched.filter((x) => x.side === "SHORT"), runs, seed, minN),
    },
  };
}

// The TIDE (named apart from the per-horizon `drift` — a DIFFERENT, mean-adjusted measure): what
// a random long vs a random short earned under the frozen R contract, averaged
// over every gradeable market-hour in the universe. Not a sample — the whole population, so no
// runs and no seed. If longs earn and shorts lose here, the window rose, and a long-leaning
// read's positive grade has to beat THIS, not zero.
export function windowTide(pools) {
  let lo = Infinity, hi = -Infinity;
  const acc = { LONG: [0, 0], SHORT: [0, 0] };
  for (const p of pools.values()) {
    for (const side of ["LONG", "SHORT"]) {
      const { hs, rs } = p[side];
      for (let i = 0; i < rs.length; i++) { acc[side][0] += rs[i]; acc[side][1]++; }
      if (hs.length) { lo = Math.min(lo, hs[0]); hi = Math.max(hi, hs[hs.length - 1]); }
    }
  }
  if (!Number.isFinite(lo)) return null;
  const side = (k) => ({ n: acc[k][1], meanR: acc[k][1] ? r2(acc[k][0] / acc[k][1]) : 0 });
  return { metric: "R", from: new Date(lo * 3600000).toISOString(), to: new Date(hi * 3600000).toISOString(), markets: pools.size, LONG: side("LONG"), SHORT: side("SHORT") };
}

// Every event a read fires on these coin sets, with what grading needs (price spine, candles,
// funding, market key). ONE builder: scoreEvents grades these, and the stress-hour study
// (stressStudy.mjs, via eventsWithR) labels the same events with the same R.
// `ctxSets` = coin sets passed as CONTEXT only, never graded: the holdout line has no BTC or main-card coin, so the main
// card's 11 sets ride along there: BTC for the reads that read BTC (btc_lead_lag), all 11 for the basket
// (relative_reversal). A set in coinSets wins.
// ── One build, many passes (2026-11-21, speed; identical output) ────────────────────────────────
// A scoreboard build runs the same read on the same coin's series several times: the main row, its out-of-sample grade,
// a registered test, the overlap block and the two conditioner studies. Each pass used to rebuild the coin's price /
// candle / funding maps, the BTC context, and the read's events. These caches key on the coin-set OBJECT (a build loads
// fresh objects, so nothing outlives it: WeakMaps let the old ones go) and the read's generator, and hand back the same
// read-only maps and event lists. Nothing mutates them (checked); the output is pinned byte for byte against the old
// path by axisbt.memo.test.mjs.
const _coinMaps = new WeakMap();
const coinMaps = (cs) => { if (!BUILD_CACHES) return {}; let d = _coinMaps.get(cs); if (!d) { d = {}; _coinMaps.set(cs, d); } return d; };
const pmapOf = (cs) => (coinMaps(cs).pmap ??= priceByHour(cs.oiHist));
const cbhOf = (cs) => (coinMaps(cs).cbh ??= candlesByHour(cs.candleHist));
const fmapOf = (cs) => (coinMaps(cs).fmap ??= fundingByHour(cs.oiHist, `PERP_${cs.coin}_USDC`));
// A coin's drift over h hours depends only on its price spine, never on the read: every read on the same coin in one
// build used to re-walk the whole spine per horizon. Cached per spine (pmap, itself built once per coin set) + h.
const _drift = new WeakMap();
function coinDriftOf(pmap, h) {
  if (!BUILD_CACHES) return coinDrift(pmap, h);
  let m = _drift.get(pmap);
  if (!m) { m = new Map(); _drift.set(pmap, m); }
  if (!m.has(h)) m.set(h, coinDrift(pmap, h));
  return m.get(h);
}
const NO_BTC = {};
const _btcCtx = new WeakMap();
// BTC context off the DEEPEST btc series (candle closes preferred) so the RS/veto reaches back over the candle-depth
// lookback, not just the shallow oi window. Built once per BTC set.
function btcCtxOf(btcCs) {
  if (!btcCs) return {};
  let c = BUILD_CACHES ? _btcCtx.get(btcCs) : null;
  if (!c) {
    const btcSeries = priceSeries(btcCs);
    c = { btcMap: btcRegimeByHour(btcSeries), btcPrice: priceByHour(btcSeries), btcCandles: candlesByHour(btcCs.candleHist) };
    _btcCtx.set(btcCs, c);
  }
  return c;
}
// The 11-coin basket (relative_reversal, batch 10, registered 2026-12-18): the main card's 11 coin sets, taken from the
// graded sets and the context sets together, first of each coin wins. A holdout coin is never one of them (BASKET_COINS
// names the main card only), so the holdout line measures its coins against the main card's median and never joins it.
function basketSetsOf(coinSets, ctxSets) {
  const seen = new Set(), out = [];
  for (const cs of [...(coinSets || []), ...(ctxSets || [])]) {
    const c = String(cs?.coin || "").toUpperCase();
    if (BASKET_COINS.includes(c) && !seen.has(c)) { seen.add(c); out.push(cs); }
  }
  return out;
}
// Only the reads that read the basket get it (the page: "keep it out of every other read's context"); every other read
// gets BTC's context object exactly as before.
const BASKET_GENS = new Set(EXPLORER_READS.filter((r) => BASKET_READS.includes(r.name)).map((r) => r.gen));
const _ids = new WeakMap();
let _nextId = 1;
const idOf = (o) => { let i = _ids.get(o); if (!i) { i = _nextId++; _ids.set(o, i); } return i; };
const _basketCtxs = new WeakMap();
/** BTC's context + `basket24` (the basket's median 24h move by hour): one object per (BTC set, basket sets) in a build. */
function basketCtxOf(btcCs, basketSets) {
  const make = () => ({ ...btcCtxOf(btcCs), basket24: basketContext(basketSets).basket24 });
  if (!BUILD_CACHES) return make();
  const anchor = basketSets[0] || btcCs || NO_BTC;
  let m = _basketCtxs.get(anchor);
  if (!m) { m = new Map(); _basketCtxs.set(anchor, m); }
  const key = `${btcCs ? idOf(btcCs) : 0}|${basketSets.map(idOf).join(",")}`;
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
}
// The basis group (basis_relative_fade, batch 11, registered 2026-12-19): the same main-card sets, read by
// basisGroupContext, which takes only the nine basis coins from them (ARB / WLD have no basis; a holdout coin never joins).
// Only a basis-group read gets it, like the basket.
const BASIS_GENS = new Set(EXPLORER_READS.filter((r) => BASIS_GROUP_READS.includes(r.name)).map((r) => r.gen));
const _basisCtxs = new WeakMap();
/** BTC's context + `basisGroup` (the nine basis coins' median basis by hour): one object per (BTC set, basket sets). */
function basisCtxOf(btcCs, basketSets) {
  const make = () => ({ ...btcCtxOf(btcCs), basisGroup: basisGroupContext(basketSets).basisGroup });
  if (!BUILD_CACHES) return make();
  const anchor = basketSets[0] || btcCs || NO_BTC;
  let m = _basisCtxs.get(anchor);
  if (!m) { m = new Map(); _basisCtxs.set(anchor, m); }
  const key = `${btcCs ? idOf(btcCs) : 0}|${basketSets.map(idOf).join(",")}`;
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
}
// The strength ranking (xs_regime_momo, batch 14): the same main-card sets, BTC as the yardstick, the other ten ranked
// (xsContext). Only that read gets it, like the basket.
const XS_GENS = new Set(EXPLORER_READS.filter((r) => XS_READS.includes(r.name)).map((r) => r.gen));
const _xsCtxs = new WeakMap();
/** BTC's context + `xs` (the group's strength line by hour): one object per (BTC set, basket sets). */
function xsCtxOf(btcCs, basketSets) {
  const make = () => ({ ...btcCtxOf(btcCs), xs: xsContext(basketSets).xs });
  if (!BUILD_CACHES) return make();
  const anchor = basketSets[0] || btcCs || NO_BTC;
  let m = _xsCtxs.get(anchor);
  if (!m) { m = new Map(); _xsCtxs.set(anchor, m); }
  const key = `${btcCs ? idOf(btcCs) : 0}|${basketSets.map(idOf).join(",")}`;
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
}
const _genRuns = new WeakMap();
/** A read's events on one coin, under one BTC context (+ one basket / basis group for those reads): run once per build. */
function genEventsOf(gen, cs, btcCs, basketSets = []) {
  const ctxOf = () => (BASKET_GENS.has(gen) ? basketCtxOf(btcCs, basketSets)
    : BASIS_GENS.has(gen) ? basisCtxOf(btcCs, basketSets) : XS_GENS.has(gen) ? xsCtxOf(btcCs, basketSets) : btcCtxOf(btcCs));
  if (!BUILD_CACHES) return gen(cs, pmapOf(cs), ctxOf()) || [];
  let byCs = _genRuns.get(gen);
  if (!byCs) { byCs = new WeakMap(); _genRuns.set(gen, byCs); }
  let byCtx = byCs.get(cs);
  if (!byCtx) { byCtx = new Map(); byCs.set(cs, byCtx); }
  const key = BASKET_GENS.has(gen) || BASIS_GENS.has(gen) || XS_GENS.has(gen) ? ctxOf() : btcCs || NO_BTC;
  if (!byCtx.has(key)) byCtx.set(key, gen(cs, pmapOf(cs), ctxOf()) || []);
  return byCtx.get(key);
}
const isBtcSet = (c) => String(c?.coin || "").toUpperCase() === "BTC";

// `fromMs` (optional): keep events at or after it (a registered read's out-of-sample grade) without wrapping the
// generator, so the cached run is reused.
export { buildEvents as buildReadEvents }; // the wide stop's Part 1 (wideStopPart1.mjs) grades the same events, cached
function buildEvents(coinSets, signalGen, ctxSets = null, fromMs = null) {
  // BTC context (regime map + price map) for the RS/veto gens — built once, passed to every gen.
  const btcCs = (coinSets || []).find(isBtcSet) || (ctxSets || []).find(isBtcSet);
  const basketSets = basketSetsOf(coinSets, ctxSets);
  const all = [];
  (coinSets || []).forEach((cs, i) => {
    const pmap = pmapOf(cs);
    if (pmap.size < 2) return;
    const cbh = cbhOf(cs); // for R grading (first-touch needs highs/lows)
    const mkt = mktKey(cs, i); // the SAME key buildRandomPools uses, so a replay redraws on this market
    const fmap = fmapOf(cs); // hourly per-8h funding (graded exit's "net of funding" line only)
    for (const e of genEventsOf(signalGen, cs, btcCs, basketSets)) {
      if (!e || (fromMs != null && !(e.t >= fromMs))) continue;
      if (e.side === "LONG" || e.side === "SHORT") all.push({ t: e.t, side: e.side, coin: cs.coin, mkt, pmap, cbh, fmap, rs: typeof e.rs === "number" ? e.rs : null });
    }
  });
  return all;
}

/**
 * Each event's R exactly as scoreEvents grades it (gradeEventR at the price-spine entry), for a
 * study that needs the per-event outcome (the stress-hour study). gradeEventR reads "no touch yet"
 * as 0, the same as a finished no-touch trade, so an event whose hold window (168h on the house contract; `contract` = the
 * read's own, readExit.mjs) isn't covered by the
 * coin's recorded candles yet (and hasn't touched a level) is `r: null` (pending), never a 0. An
 * event the scoreboard can't grade at all (no candles / ATR / entry) is left out, as it is there.
 * @returns {{ t:number, coin:string, side:string, r:number|null }[]}
 */
export function eventsWithR(coinSets, signalGen, ctxSets = null, contract = R_CONTRACT) {
  const lastH = new Map(); // per candle map: the newest recorded hour
  const out = [];
  for (const e of buildEvents(coinSets, signalGen, ctxSets)) {
    const h = hourBucket(e.t);
    if (contract.turn === true) { // scored once it has really ended: still open = pending
      const w = walkTrend(e.cbh, h, e.side, e.pmap.get(h), withVotes(contract, e.coin, e.cbh));
      if (w) out.push({ t: e.t, coin: e.coin, side: e.side, r: w.r });
      continue;
    }
    const r = gradeEventR(e.cbh, h, e.side, e.pmap.get(h), contract);
    if (r == null) continue;
    if (!lastH.has(e.cbh)) { let m = -Infinity; for (const k of e.cbh.keys()) if (k > m) m = k; lastH.set(e.cbh, m); }
    // On the runner contract a half winner's rest may still be open: its R isn't final until the trade is.
    const over = contract.halfAtR > 0
      ? walkRunner(e.cbh, h, e.side === "LONG", e.pmap.get(h), e.pmap.get(h) * atrPctH4At(e.cbh, h) * contract.atrMult, contract).done : r !== 0;
    const settled = over || h + contract.maxHoldH <= lastH.get(e.cbh);
    out.push({ t: e.t, coin: e.coin, side: e.side, r: settled ? r : null });
  }
  return out;
}

export function scoreEvents(coinSets, signalGen, { horizons = [4, 12, 24], minSamples = 20, exit = null, randomPools = null, gradedExit = false, ctxSets = null, fromMs = null, exitKey = GRADED_EXIT, bets = false } = {}) {
  const all = buildEvents(coinSets, signalGen, ctxSets, fromMs);
  const gxCut = typeof gradedExit === "number" ? gradedExit : GRADED_EXIT_OOS_CUTOFF_MS;
  if (!all.length) return { random: null, sides: { LONG: { events: 0, r: aggR([]) }, SHORT: { events: 0, r: aggR([]) } }, samples: 0, horizons: horizons.map((h) => ({ h, samples: 0, hitRate: 0, meanBps: 0, stable: false, verdict: "INSUFFICIENT" })), r: { available: false, samples: 0, hitRate: 0, meanR: 0, avgRWin: 0, maxDdR: 0, stable: false, verdict: "INSUFFICIENT" }, rsQuartileDist: [], headline: "bps", verdict: "INSUFFICIENT", bestHorizon: null, ...scoreExitVariants([], exit, 0, minSamples), exitGraded: gradedExit ? scoreGradedExit([], 0, minSamples, gxCut, exitKey) : null };
  // rs_quartile written on EVERY event row that carries an rs — from closes, NOT candle-gated
  // (Grok #4). Cross-sectional rank → quartile (Q1 = strongest). Exposed so Sept-14 can
  // condition on it; a top-quartile-only axis is a one-line follow-up once these matter.
  const withRs = all.filter((e) => typeof e.rs === "number").sort((a, b) => b.rs - a.rs);
  withRs.forEach((e, idx) => { e.rsQuartile = Math.min(4, Math.floor((idx / withRs.length) * 4) + 1); });
  const rsQuartileDist = withRs.length ? [1, 2, 3, 4].map((q) => withRs.filter((e) => e.rsQuartile === q).length) : [];
  const times = all.map((e) => e.t).sort((a, b) => a - b);
  const medT = times[Math.floor(times.length / 2)];
  const horizonsOut = horizons.map((h) => {
    const pnls = [], fst = [], snd = [];
    const frs = new Array(all.length); // each event's forward return, read once and reused by the drift pass below
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      const fr = frs[i] = forwardReturn(e.pmap, e.t, h);
      if (fr == null) continue;
      const pnl = callPnl(fr, e.side);
      pnls.push(pnl); (e.t <= medT ? fst : snd).push(pnl);
    }
    const a = agg(pnls), f = agg(fst), s = agg(snd);
    const stable = f.samples >= 5 && s.samples >= 5 && (f.meanBps > 0) === (s.meanBps > 0);
    let verdict = "INSUFFICIENT";
    if (a.samples >= minSamples) verdict = a.meanBps > 0 && stable ? "PREDICTIVE" : a.meanBps > 0 ? "PROMISING" : "NOISE";
    const bySide = { LONG: [], SHORT: [] };
    const base = [], ex = [], exF = [], exS = [], exBySide = { LONG: [], SHORT: [] }, baseBySide = { LONG: [], SHORT: [] };
    const driftOf = new Map(); // per coin, once per horizon
    for (let i = 0; i < all.length; i++) {
      const e = all[i], fr = frs[i];
      if (fr == null) continue;
      const pnl = callPnl(fr, e.side);
      bySide[e.side].push(pnl);
      if (!driftOf.has(e.pmap)) driftOf.set(e.pmap, coinDriftOf(e.pmap, h));
      const d = driftOf.get(e.pmap);
      if (d == null) continue;
      const b = callPnl(d, e.side), x = pnl - b;
      base.push(b); ex.push(x); (e.t <= medT ? exF : exS).push(x);
      baseBySide[e.side].push(b); exBySide[e.side].push(x);
    }
    const eA = agg(ex), eF = agg(exF), eS = agg(exS), bA = agg(base);
    const drift = {
      baseBps: bA.meanBps,                    // what the same side on the same coins made on an average hour
      excessBps: eA.meanBps,                  // the signal's move MINUS that — the part the read earned
      excessHitRate: eA.hitRate,
      excessStable: eF.samples >= 5 && eS.samples >= 5 && (eF.meanBps > 0) === (eS.meanBps > 0),
      bySide: Object.fromEntries(["LONG", "SHORT"].map((s) => [s, { baseBps: agg(baseBySide[s]).meanBps, excessBps: agg(exBySide[s]).meanBps, samples: exBySide[s].length }])),
    };
    return { h, ...a, stable, verdict, bySide: sideSplit(bySide), drift };
  });
  const bestHorizon = horizonsOut.reduce((b, x) => (x.meanBps > (b ? b.meanBps : -Infinity) ? x : b), null);
  // THESIS-IN-R headline (Grok #2): grade every event first-touch in R off the logged candles.
  const rSamples = [], rFst = [], rSnd = [];
  for (const e of all) {
    const entry = e.pmap.get(hourBucket(e.t));
    const r = gradeEventR(e.cbh, hourBucket(e.t), e.side, entry, withVotes(GRADED_CONTRACTS[exitKey], e.coin, e.cbh));
    e._r = r; // graded once; the side split and the random baseline reuse it
    if (r == null) continue;
    rSamples.push({ t: e.t, r }); (e.t <= medT ? rFst : rSnd).push(r);
  }
  const rPnls = rSamples.map((x) => x.r);
  const rA = aggR(rPnls), rF = aggR(rFst), rS = aggR(rSnd);
  const rStable = rF.samples >= 5 && rS.samples >= 5 && (rF.meanR > 0) === (rS.meanR > 0);
  let rVerdict = "INSUFFICIENT";
  if (rA.samples >= minSamples) rVerdict = rA.meanR > 0 && rStable ? "PREDICTIVE" : rA.meanR > 0 ? "PROMISING" : "NOISE";
  // Grok's headline row: E[R] (meanR) · hit_rate · n · avg_R|win · max_dd_R.
  const rWins = rPnls.filter((x) => x > 0);
  const avgRWin = rWins.length ? Math.round((rWins.reduce((s, x) => s + x, 0) / rWins.length) * 100) / 100 : 0;
  let cum = 0, peak = 0, maxDd = 0; // max drawdown in R over the time-ordered cumulative curve
  for (const { r: rv } of rSamples.slice().sort((a, b) => a.t - b.t)) { cum += rv; peak = Math.max(peak, cum); maxDd = Math.max(maxDd, peak - cum); }
  const r = { available: rA.samples > 0, ...rA, avgRWin, maxDdR: Math.round(maxDd * 100) / 100, stable: rStable, verdict: rVerdict };
  // Headline = R once we have enough R-graded samples (the right object); forward-bps is the
  // fallback until candles mature, and stays as a secondary read either way.
  const useR = rA.samples >= minSamples;
  // The preset's own exit, when a preset trades this read (AXIS_EXITS). Informational: it
  // does NOT change the axis verdict (that grades the READ); it says whether the read
  // survives the exit the agent actually uses.
  const exitGrades = scoreExitVariants(all, exit, medT, minSamples);
  const exitGraded = gradedExit ? scoreGradedExit(all, medT, minSamples, gxCut, exitKey) : null;
  const rBySide = { LONG: [], SHORT: [] };
  for (const e of all) if (e._r != null) rBySide[e.side].push(e._r);
  const sides = {
    LONG: { events: all.filter((e) => e.side === "LONG").length, r: aggR(rBySide.LONG) },
    SHORT: { events: all.filter((e) => e.side === "SHORT").length, r: aggR(rBySide.SHORT) },
  };
  const random = randomPools ? randomEntryBaselineR(all, randomPools) : null;
  // /proof's Vs random (separateBets.mjs): the same signals moved in time together. Only where a caller asks for it.
  const together = bets && randomPools ? { bets: separateBetsBySide(all.filter((e) => e._r != null).map((e) => ({ h: hourBucket(e.t), mkt: e.mkt, side: e.side, r: e._r })), randomPools) } : {};
  return { ...together, random, sides, samples: all.length, horizons: horizonsOut, r, rsQuartileDist, headline: useR ? "R" : "bps", verdict: useR ? rVerdict : (bestHorizon ? bestHorizon.verdict : "INSUFFICIENT"), bestHorizon, ...exitGrades, exitGraded };
}

// The full scorecard across every registered axis, ranked by best-horizon mean return.
// SHADOW exit contracts: a read NO preset trades, graded with a preset's exits so it can be
// compared like-for-like. It does NOT create a preset and is NOT in AXIS_EXITS (which the
// /intel/evidence replay turns into a live config — a shadow there would replay the WRONG rule).
export const SHADOW_EXITS = Object.freeze({
  basis_dev_x_cvd: Object.freeze({ shadowOf: "basis-cvd-stack", exit: Object.freeze({ ...AXIS_EXITS.basis_x_cvd, preset: "shadow:basis-cvd-stack" }) }),
});

export const AXES = [
  { name: "funding_fade", label: "Funding fade (baseline)", gen: fundingFadeEvents },
  { name: "cvd_divergence", label: "CVD divergence", gen: cvdDivergenceEvents },
  { name: "basis_extreme", label: "Basis extreme fade (perp premium/discount)", gen: basisExtremeEvents },
  { name: "liq_flush", label: "Liquidation-flush reversion", gen: liqFlushEvents },
  { name: "basis_x_smart", label: "Basis extreme × smart money agrees", gen: basisXsmartEvents },
  { name: "basis_x_liqflush", label: "Basis extreme × liq-flush timing", gen: basisXliqEvents },
  { name: "basis_x_cvd", label: "Basis extreme × CVD divergence", gen: basisXcvdEvents },
  { name: "basis_dev", label: "Basis vs its usual level (two-sided)", gen: basisDevEvents },
  { name: "basis_dev_x_cvd", label: "Basis vs usual (two-sided) × CVD divergence", gen: basisDevXcvdEvents },
  { name: "smart_fade", label: "Funding fade × smart money", gen: smartFadeEvents },
  { name: "smart_follow", label: "Follow smart money", gen: smartFollowEvents },
  { name: "rsi_reset_held", label: "RSI reset held 45+ (A: uptrend)", gen: rsiResetEvents },
  { name: "rsi_reset_trend", label: "RSI reset held + trend_up (B: +regime)", gen: rsiResetTrendEvents },
  // ⚠️ Grok's catch: the SMA-anchor / close-to-close-vol versions are PROXIES for the real
  // weekly-VWAP + true-ATR spec — labeled _proxy so the Sept-14 scorecard never mistakes a
  // proxy row for the spec (D0/D1 = the real candle versions below; _proxy = the stand-ins).
  { name: "rs_value_pullback", label: "D0_proxy: RS + value pullback (SMA anchor · close-vol PROXY)", gen: rsValuePullbackEvents },
  { name: "rs_value_pullback_rsi", label: "D1_proxy: + RSI≥45 (SMA anchor · close-vol PROXY)", gen: rsValuePullbackRsiEvents },
  { name: "rs_value_pullback_candle", label: "D0_candle: RS + value pullback (real weekly VWAP · true ATR)", gen: rsValuePullbackCandleEvents },
  { name: "rs_value_pullback_candle_rsi", label: "D1_candle: + RSI≥45 (real VWAP · true ATR)", gen: rsValuePullbackCandleRsiEvents },
  { name: "rs_value_pullback_rotation", label: "D2: + volume rotation (real VWAP/ATR · 2nd veto)", gen: rsValuePullbackRotationEvents },
  { name: "rsi_reset_deep", label: "RSI reset <45 (uptrend)", gen: rsiResetDeepEvents },
  // The explorer reads registered 2026-10-16 (docs/research/explorers-prereg.md). Graded like every
  // read; only their events after 2026-10-17T00:00Z count toward a pipeline stage (the rest is in-sample).
  ...EXPLORER_READS.map((r) => ({ name: r.name, label: r.label, gen: r.gen })),
];

// Bucket the RS-ranked universe into quartiles (Q1 = strongest, "fastest horses"). Lets
// the harness condition on TOP-QUARTILE relative strength rather than a binary rs>0.
export function rsQuartiles(universe) {
  const n = (universe || []).length;
  if (!n) return [];
  return universe.map((u, idx) => ({ ...u, rsRank: idx + 1, quartile: Math.min(4, Math.floor((idx / n) * 4) + 1) }));
}

export function runScorecard(coinSets, cfg = {}) {
  const randomPools = buildRandomPools(coinSets); // every (market, side, hour) graded ONCE, shared by all reads
  // `onPools` (optional): hands the same pools to a caller that compares with random entries after the build (the shadow
  // counter, shadowCount.mjs), so nothing grades the universe twice. The payload is unchanged.
  // A read on an exit of its own (readExit.mjs) is graded against random entries on THAT exit: one more pool per exit in use.
  const poolsByExit = new Map([[GRADED_EXIT, randomPools]]);
  const poolsOf = (key) => { if (!poolsByExit.has(key)) poolsByExit.set(key, buildRandomPools(coinSets, GRADED_CONTRACTS[key])); return poolsByExit.get(key); };
  if (typeof cfg.onPools === "function") cfg.onPools(randomPools, poolsOf);
  const tide = windowTide(randomPools);
  const only = Array.isArray(cfg.axes) ? new Set(cfg.axes) : null; // the holdout line grades a subset
  const axes = AXES.filter((a) => !only || only.has(a.name)).map((a) => {
    const shadow = !AXIS_EXITS[a.name] && SHADOW_EXITS[a.name];
    const gx = GRADED_EXIT_AXES.includes(a.name) ? GRADED_EXIT_CUTOFFS[a.name] : false;
    const exitKey = exitKeyOfRead(a.name), own = { exitKey, randomPools: poolsOf(exitKey) };
    const s = scoreEvents(coinSets, a.gen, { ...cfg, ...own, exit: AXIS_EXITS[a.name] || (shadow ? shadow.exit : null), gradedExit: gx, bets: !!cfg.oosExclude });
    if (shadow) for (const g of [s.exit, s.exit24h]) if (g) { g.presetExit = false; g.shadowOf = shadow.shadowOf; }
    const row = { name: a.name, label: a.label, verdict: s.verdict, headline: s.headline, r: s.r, sides: s.sides, random: s.random, ...(s.bets ? { bets: s.bets } : {}), rsQuartileDist: s.rsQuartileDist, best: s.bestHorizon, horizons: s.horizons, exit: s.exit, exit24h: s.exit24h, exitGraded: s.exitGraded, ...(hasOwnExit(a.name) ? { contract: { key: exitKey, ...contractOfRead(a.name) } } : {}) };
    // A pipeline read (app/lib/readPipeline.mjs): the SAME grade on events after its registration
    // only. The row above is the whole recorded history = in-sample; only `oos` counts for a stage.
    const reg = (cfg.registered || []).find((x) => x.axis === a.name);
    // `oosExclude` (main card: the holdout coins) keeps a coin that is on BOTH lists — SUI, on the
    // main card for its older reads — out of the main card's out-of-sample grade, so no event is
    // counted on both lines. The in-sample row above is unchanged.
    const oosSets = cfg.oosExclude ? coinSets.filter((cs) => !cfg.oosExclude(cs.coin)) : coinSets;
    if (reg) row.oos = { since: new Date(reg.fromMs).toISOString(), ...(cfg.oosExclude ? { excludedCoins: coinSets.filter((cs) => cfg.oosExclude(cs.coin)).map((cs) => cs.coin) } : {}), ...registeredGrade(oosSets, a.gen, reg.fromMs, { ...cfg, ...own, gradedExit: gx === false ? false : reg.fromMs, bets: !!cfg.oosExclude /* the main card's line, the one /proof prints */ }) };
    // A registered TEST of a read that isn't a pipeline read (e.g. the Basis × CVD regime window,
    // app/lib/regimeWindow.mjs): the same grade as `oos`, from its own date, under its own key, with
    // the graded exit counted from that date. Additive: every other field of the row is unchanged.
    for (const t of (cfg.tests || []).filter((x) => x.axis === a.name && x.key && !(x.key in row))) {
      row[t.key] = { since: new Date(t.fromMs).toISOString(), ...(cfg.oosExclude ? { excludedCoins: coinSets.filter((cs) => cfg.oosExclude(cs.coin)).map((cs) => cs.coin) } : {}), ...registeredGrade(oosSets, a.gen, t.fromMs, { ...cfg, ...own, gradedExit: t.fromMs }) };
    }
    return row;
  });
  // rank: PREDICTIVE > PROMISING > NOISE > INSUFFICIENT, then by the HEADLINE metric —
  // meanR once R-graded (the right object), else forward-bps until candles mature.
  const RANK = { PREDICTIVE: 3, PROMISING: 2, NOISE: 1, INSUFFICIENT: 0 };
  const metric = (a) => (a.r && a.r.available ? a.r.meanR * 1000 : (a.best ? a.best.meanBps : -1e9));
  axes.sort((x, y) => (RANK[y.verdict] - RANK[x.verdict]) || (metric(y) - metric(x)));
  // UNIVERSE — rank the coins by relative strength vs BTC (Grok's "fastest horses").
  // Surfaced so the RS filter (the C/D isolation) can be applied + shown; the map is the product.
  const btc = (coinSets || []).find((c) => String(c.coin || "").toUpperCase() === "BTC");
  const universe = btc
    ? rsQuartiles(coinSets.filter((c) => c !== btc).map((c) => ({ coin: c.coin, rs: relStrength(c.oiHist, btc.oiHist) })).filter((x) => x.rs != null).sort((a, b) => b.rs - a.rs))
    : [];
  const overlap = (cfg.overlapPairs || []).map(([x, y]) => readOverlap(coinSets, x, y));
  return { axes, tide, coins: coinSets.length, universe, ...(overlap.length ? { overlap } : {}) };
}

// The out-of-sample grade of one read: its own generator, events at or after `fromMs` only.
function registeredGrade(coinSets, gen, fromMs, opts) {
  const s = scoreEvents(coinSets, gen, { ...opts, fromMs });
  return { verdict: s.verdict, r: s.r, sides: s.sides, random: s.random, exitGraded: s.exitGraded, ...(opts.bets ? { bets: s.bets || { days: 0, pct: null } } : {}) };
}

// Pairs of reads that are one bet: app/lib/overlapPairs.mjs (shared with the brain's family-agreement bot since 2026-12-22).
export { OVERLAP_PAIRS } from "../../app/lib/overlapPairs.mjs";

// ── OVERLAP: are two reads one bet? ────────────────────────────────────────────────────────
// Two reads that fire on the same coin, same side, within `windowH` hours of each other are the
// same bet counted twice. Counts only (no outcomes), so it can't be mined for a better subset.
// `marketWide` = the other read fired on ANY coin, same side, within the window (a shared regime).
export function readOverlap(coinSets, nameA, nameB, { windowH = 24 } = {}) {
  const genOf = (n) => AXES.find((a) => a.name === n)?.gen;
  const gA = genOf(nameA), gB = genOf(nameB);
  if (!gA || !gB) return { a: nameA, b: nameB, error: "unknown axis" };
  const btcCs = (coinSets || []).find(isBtcSet);
  const basketSets = basketSetsOf(coinSets, null); // the same basket buildEvents hands relative_reversal on this card
  const evs = (gen) => {
    const out = [];
    for (const cs of coinSets || []) {
      if (pmapOf(cs).size < 2) continue;
      for (const e of genEventsOf(gen, cs, btcCs, basketSets)) if (e && (e.side === "LONG" || e.side === "SHORT")) out.push({ coin: cs.coin, side: e.side, h: hourBucket(e.t) });
    }
    return out;
  };
  const A = evs(gA), B = evs(gB);
  const near = (x, list, sameCoin, w) => list.some((y) => y.side === x.side && (!sameCoin || y.coin === x.coin) && Math.abs(y.h - x.h) <= w);
  const share = (X, Y, sameCoin, w) => (X.length ? Math.round((X.filter((x) => near(x, Y, sameCoin, w)).length / X.length) * 1000) / 10 : null);
  const firstLast = (X) => (X.length ? [Math.min(...X.map((x) => x.h)), Math.max(...X.map((x) => x.h))] : null);
  const [fa, fb] = [firstLast(A), firstLast(B)];
  const common = fa && fb ? [Math.max(fa[0], fb[0]), Math.min(fa[1], fb[1])] : null;
  return {
    a: nameA, b: nameB, windowH,
    aEvents: A.length, bEvents: B.length,
    sameHour: A.filter((x) => near(x, B, true, 0)).length,
    aWithB: share(A, B, true, windowH), bWithA: share(B, A, true, windowH),
    aWithBMarketWide: share(A, B, false, windowH), bWithAMarketWide: share(B, A, false, windowH),
    commonWindow: common && common[1] >= common[0] ? { from: new Date(common[0] * 3600000).toISOString(), to: new Date(common[1] * 3600000).toISOString() } : null,
    aInCommon: common ? A.filter((x) => x.h >= common[0] && x.h <= common[1]).length : 0,
    bInCommon: common ? B.filter((x) => x.h >= common[0] && x.h <= common[1]).length : 0,
  };
}

// ── The HOLDOUT line (docs/research/holdout-universe-prereg.md) ────────────────────────────────
// Eight coins the basis read was never looked at on (app/lib/recordedUniverse.mjs), recorded from
// 2026-10-16. They are graded on their OWN line and never pooled into the main card.
// The main card: any holdout coin already on it (SUI, there for its other reads) keeps those reads
// but gets its flow series (basis, CVD, OKX open interest) emptied — exactly what the card saw before they were recorded.
export function withoutHoldoutFlow(coinSets, isHoldout) {
  return (coinSets || []).map((cs) => (isHoldout(cs.coin) ? { ...cs, basisHist: [], cvdHist: [], spotCvdHist: [], okxOiHist: [] } : cs));
}

// The holdout line: the holdout coins alone, graded by the same runScorecard on `axes` only.
export function runHoldoutScorecard(holdoutSets, cfg = {}) {
  const sc = runScorecard(holdoutSets, cfg);
  return { coins: holdoutSets.map((c) => c.coin), axes: sc.axes, tide: sc.tide };
}
