// ── Explorer reads, batch 6 — DRAFTS (2026-11-30) ───────────────────────────────────────────────
// docs/research/batch6-*-prereg.md (one page a read, each UNSIGNED). borst 2026-11-30: "draft 4–6 new reads, each with
// its own pre-registration page, for me to sign or kill. Holdout coins stay held out."
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades these
// (explorerDrafts6.test.mjs fails if either happens). The only thing allowed to run a generator here is the COUNT-ONLY
// power check (tools/explorers/powerCheck.mjs --batch=6): event counts, never a return, a hit rate or an R. A draft
// moves UNCHANGED into explorerReads.mjs only when borst signs its page; a changed rule after that is a new name.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }], decided on data up to and including the deciding
// bar. Candle reads stamp the event at the deciding bar's CLOSE (bar open + 1h); oi:hist reads at the row's own time.
// Every window walks a fixed number of hours per hour (O(n · window)), per the scoreboard's CPU rule. Percentiles are
// mid-rank (ties count half), as in every batch before this one.
import { hourBucket } from "../../app/lib/basisStack.mjs";

const H = 3600000;
const MONTH_H = 30 * 24;

function byHour(rows, ok) {
  const m = new Map();
  for (const r of [...(rows || [])].sort((a, b) => Number(a.t) - Number(b.t))) if (r && ok(r)) m.set(hourBucket(r.t), r);
  return m;
}
const candleMap = (candleHist) => byHour(candleHist, (c) => [c.o, c.h, c.l, c.c].every(Number.isFinite) && c.c > 0);
const oiMap = (oiHist) => byHour(oiHist, (p) => Number.isFinite(p.price) && p.price > 0);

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

// ── A · alt_solo_spike_fade ──────────────────────────────────────────────────────────────────────
// An alt makes a 1h move at or above the 99th percentile of its own |1h return| over the prior 30 days (≥ 360 hours)
// while BTC's |1h return| that same hour sits at or below the median of BTC's own prior 30 days: the market was quiet,
// only this coin moved. Fade it at the bar's close: spike up → SHORT, spike down → LONG. Alts only (BTC never fires).
// Cooldown 12h per coin. Reads ctx.btcCandles (BTC's hour → candle map, the context btc_lead_lag already gets).
// Not a mirror of btc_lead_lag: that read fires only on a BTC IMPULSE (≥ p90); this one only when BTC is quiet (≤ p50),
// so the two can never fire on the same hour.
export const SOLO = Object.freeze({ altPct: 0.99, btcMax: 0.5, lookbackH: MONTH_H, minHistory: 360, cooldownH: 12 });
function absRetRanks(cbh, p) {
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const { hs, vs } = series(hours, (h) => { const a = cbh.get(h), b = cbh.get(h - 1); return b && b.c > 0 ? a.c / b.c - 1 : NaN; });
  const abs = vs.map(Math.abs), lo = windowStarts(hs, p.lookbackH);
  return { hs, vs, abs, lo };
}
export function altSoloSpikeFadeEvents(cs, _pmap, ctx = {}, p = SOLO) {
  if (String(cs.coin || "").toUpperCase() === "BTC") return [];
  const btc = ctx && ctx.btcCandles instanceof Map ? ctx.btcCandles : null;
  if (!btc || !btc.size) return [];
  const cbh = candleMap(cs.candleHist);
  const alt = absRetRanks(cbh, p), b = absRetRanks(btc, p);
  const bIdx = new Map(b.hs.map((h, i) => [h, i]));
  const ev = [];
  let last = -Infinity;
  for (let i = 0; i < alt.hs.length; i++) {
    const h = alt.hs[i], r = alt.vs[i];
    if (r === 0 || h - last < p.cooldownH || i - alt.lo[i] < p.minHistory) continue;
    const j = bIdx.get(h);
    if (j == null || j - b.lo[j] < p.minHistory) continue;
    const ra = rankIn(alt.abs, alt.lo[i], i, alt.abs[i]);
    if (!(ra >= p.altPct)) continue;
    const rb = rankIn(b.abs, b.lo[j], j, b.abs[j]);
    if (!(rb <= p.btcMax)) continue;
    ev.push({ t: Number(cbh.get(h).t) + H, side: r > 0 ? "SHORT" : "LONG" });
    last = h;
  }
  return ev;
}

// ── B · oi_trend_confirm ─────────────────────────────────────────────────────────────────────────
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

// ── C · volume_climax_fade ───────────────────────────────────────────────────────────────────────
// A strong run, then one bar that buys (or sells) the extreme on heavy volume and gets rejected. At the close of hourly
// bar h: the 24h move into it (close h−1 vs close h−25) ranks at or above the 90th percentile of the coin's |24h move|
// over the prior 30 days (≥ 360 samples); bar h prints a new 24h extreme in that direction (its high above the prior
// 24 bars' highs for a run up; its low below their lows for a run down); its volume is ≥ 3× the average of the 20 bars
// before it; and it closes in the third of its range against the run (run up: close ≤ low + range/3). Trade against
// the run at that close. Cooldown 24h per coin. Candles only.
// Not a mirror of oi_div_reversal (which reads OI, never volume or the bar's shape) nor of shelf_breakdown_short.
export const CLIMAX = Object.freeze({ runPct: 0.9, volX: 3, volBars: 20, closeThird: 1 / 3, lookbackH: MONTH_H, minHistory: 360, cooldownH: 24 });
export function volumeClimaxFadeEvents(cs, _pmap, _ctx, p = CLIMAX) {
  const cbh = candleMap(cs.candleHist);
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const run = series(hours, (h) => { const a = cbh.get(h - 1), b = cbh.get(h - 25); return a && b && b.c > 0 ? a.c / b.c - 1 : NaN; });
  const absRun = run.vs.map(Math.abs), lo = windowStarts(run.hs, p.lookbackH);
  const ev = [];
  let last = -Infinity;
  for (let i = 0; i < run.hs.length; i++) {
    const h = run.hs[i], r = run.vs[i], bar = cbh.get(h);
    if (r === 0 || h - last < p.cooldownH || i - lo[i] < p.minHistory) continue;
    const v = Number(bar.v);
    if (!(v > 0)) continue;
    let vs = 0, vn = 0, hi = -Infinity, lw = Infinity, full = true;
    for (let k = 1; k <= 24; k++) {
      const c = cbh.get(h - k);
      if (!c) { full = false; break; }
      if (k <= p.volBars) { if (Number.isFinite(c.v)) { vs += Number(c.v); vn++; } }
      if (c.h > hi) hi = c.h;
      if (c.l < lw) lw = c.l;
    }
    if (!full || vn < p.volBars || !(vs > 0) || !(v >= p.volX * (vs / vn))) continue;
    const range = bar.h - bar.l;
    if (!(range > 0)) continue;
    const up = r > 0;
    if (up ? !(bar.h > hi && bar.c <= bar.l + range * p.closeThird) : !(bar.l < lw && bar.c >= bar.h - range * p.closeThird)) continue;
    if (!(rankIn(absRun, lo[i], i, absRun[i]) >= p.runPct)) continue;
    ev.push({ t: Number(bar.t) + H, side: up ? "SHORT" : "LONG" });
    last = h;
  }
  return ev;
}

// ── D · funding_flip ─────────────────────────────────────────────────────────────────────────────
// Funding changes sign after a settled stretch. At an oi:hist row (hour h): funding < 0 while ≥ 90% of the rows in the
// prior 72 hours (at least 60 rows) had funding > 0, and the row just before h was ≥ 0 (the first flip) → LONG: shorts
// now pay into a market that paid longs for three days. The mirror (funding > 0 after ≥ 90% negative) → SHORT.
// Cooldown 72h per coin. Funding only, no price condition.
// Not funding_fade (a level extreme, faded) nor funding_reset (batch 2 C, dropped: an extreme that cleared by price).
export const FLIP = Object.freeze({ priorH: 72, share: 0.9, minRows: 60, cooldownH: 72 });
export function fundingFlipEvents(cs, _pmap, _ctx, p = FLIP) {
  const om = oiMap(cs.oiHist);
  const fd = series([...om.keys()].sort((a, b) => a - b), (h) => { const f = Number(om.get(h).funding); return Number.isFinite(f) ? f : NaN; });
  const lo = windowStarts(fd.hs, p.priorH);
  const ev = [];
  let last = -Infinity;
  for (let i = 1; i < fd.hs.length; i++) {
    const h = fd.hs[i], f = fd.vs[i], n = i - lo[i];
    if (f === 0 || h - last < p.cooldownH || n < p.minRows) continue;
    const prev = fd.vs[i - 1];
    if (f < 0 ? !(prev >= 0) : !(prev <= 0)) continue;
    let same = 0;
    for (let k = lo[i]; k < i; k++) if (f < 0 ? fd.vs[k] > 0 : fd.vs[k] < 0) same++;
    if (!(same / n >= p.share)) continue;
    ev.push({ t: Number(om.get(h).t), side: f < 0 ? "LONG" : "SHORT" });
    last = h;
  }
  return ev;
}

// ── E · eth_lead_lag ─────────────────────────────────────────────────────────────────────────────
// btc_lead_lag's mechanism with ETH as the leader, on hours BTC did NOT lead. At the close of hourly bar h: ETH's 1h
// return ranks at or above the 90th percentile of ETH's |1h return| over the prior 30 days (≥ 360 hours), BTC's |1h
// return| that hour ranks BELOW its own 90th percentile (so btc_lead_lag cannot fire on it), and the alt moved less than
// 0.75 × |ETH's return| in ETH's direction (or the other way) → follow ETH on the alt. Alts only: BTC and ETH never fire.
// Cooldown 12h per coin. Reads ctx.btcCandles + ctx.ethCandles. A cousin of a read that is a Lead today, written after
// seeing that: the page says so, and registering it needs axisbt to pass ETH's candles as context (ctxSets is BTC only).
export const ETH_LAG = Object.freeze({ pct: 0.9, btcBelow: 0.9, lookbackH: MONTH_H, minHistory: 360, lagFrac: 0.75, cooldownH: 12 });
export function ethLeadLagEvents(cs, _pmap, ctx = {}, p = ETH_LAG) {
  const coin = String(cs.coin || "").toUpperCase();
  if (coin === "BTC" || coin === "ETH") return [];
  const eth = ctx && ctx.ethCandles instanceof Map ? ctx.ethCandles : null;
  const btc = ctx && ctx.btcCandles instanceof Map ? ctx.btcCandles : null;
  if (!eth || !eth.size || !btc || !btc.size) return [];
  const e = absRetRanks(eth, p), b = absRetRanks(btc, p);
  const bIdx = new Map(b.hs.map((h, i) => [h, i]));
  const cbh = candleMap(cs.candleHist);
  const ev = [];
  let last = -Infinity;
  for (let i = 0; i < e.hs.length; i++) {
    const h = e.hs[i], r = e.vs[i];
    if (r === 0 || h - last < p.cooldownH || i - e.lo[i] < p.minHistory) continue;
    const a = cbh.get(h), a0 = cbh.get(h - 1);
    if (!a || !a0) continue;
    if (!(rankIn(e.abs, e.lo[i], i, e.abs[i]) >= p.pct)) continue;
    const j = bIdx.get(h);
    if (j == null || j - b.lo[j] < p.minHistory) continue;
    if (!(rankIn(b.abs, b.lo[j], j, b.abs[j]) < p.btcBelow)) continue;
    const alt = a.c / a0.c - 1;
    if (!(Math.sign(r) * alt < p.lagFrac * Math.abs(r))) continue;
    ev.push({ t: Number(a.t) + H, side: r > 0 ? "LONG" : "SHORT" });
    last = h;
  }
  return ev;
}

// ── F · or_squeeze_break ─────────────────────────────────────────────────────────────────────────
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

export const DRAFT_READS_6 = Object.freeze([
  { name: "alt_solo_spike_fade", gen: altSoloSpikeFadeEvents, doc: "docs/research/batch6-alt-solo-spike-fade-prereg.md" },
  { name: "oi_trend_confirm", gen: oiTrendConfirmEvents, doc: "docs/research/batch6-oi-trend-confirm-prereg.md" },
  { name: "volume_climax_fade", gen: volumeClimaxFadeEvents, doc: "docs/research/batch6-volume-climax-fade-prereg.md" },
  { name: "funding_flip", gen: fundingFlipEvents, doc: "docs/research/batch6-funding-flip-prereg.md" },
  { name: "eth_lead_lag", gen: ethLeadLagEvents, doc: "docs/research/batch6-eth-lead-lag-prereg.md" },
  { name: "or_squeeze_break", gen: orSqueezeBreakEvents, doc: "docs/research/batch6-or-squeeze-break-prereg.md" },
]);
export const DRAFT_GENS_6 = Object.freeze(Object.fromEntries(DRAFT_READS_6.map((r) => [r.name, r.gen])));
