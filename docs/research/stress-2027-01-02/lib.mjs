// Shared by the stress scripts. Signals, votes, the ATR and Slow Trend's walk are the DEPLOYED functions, imported, never copied.
import fs from "node:fs";
import { h4Atr14FracAt } from "../../../app/lib/atr.mjs";
import { levelReclaimEvents, LEVEL } from "../../../app/lib/levelReclaim.mjs";
import { slowTrendEvents, walkTrend, TREND_LOOKBACKS } from "../../../app/lib/slowTrend.mjs";
import { R_CONTRACT_RUNNER, R_CONTRACT_TREND } from "../../../app/lib/rContract.mjs";
export { levelReclaimEvents, LEVEL };
export const DIR = process.env.STRESS_DIR, H = 3600000, M5 = 300000, T0 = Date.parse("2017-08-01T00:00:00Z"), T1 = Date.parse("2027-01-01T00:00:00Z");
export const COINS = ["BTC", "ETH", "SOL"], H0 = T0 / H, H1 = T1 / H, D0 = H0 / 24, D1 = H1 / 24, CUT = Date.parse("2022-01-01T00:00:00Z");
export const WIN = { before: [T0, CUT], picked: [CUT, T1], all: [T0, T1] };
const f64 = (p) => { const b = fs.readFileSync(p); return new Float64Array(b.buffer, b.byteOffset, b.length / 8); };
export function load(coin) {
  const a = f64(`${DIR}/${coin}.f64`).slice(), fu = f64(`${DIR}/${coin}.fund`).slice(), rows = [], bars = new Map();
  for (let h = 0; h < H1 - H0; h++) {
    let o = NaN, hi = -Infinity, lo = Infinity, c = NaN;
    for (let k = h * 12; k < h * 12 + 12; k++) { if (Number.isNaN(a[k * 4])) continue; if (Number.isNaN(o)) o = a[k * 4]; hi = Math.max(hi, a[k * 4 + 1]); lo = Math.min(lo, a[k * 4 + 2]); c = a[k * 4 + 3]; }
    if (!Number.isNaN(o)) { const r = { t: (h + H0) * H, o, h: hi, l: lo, c }; rows.push(r); bars.set(h + H0, r); }
  }
  const fund = new Map(); for (let i = 0; i < fu.length; i += 2) fund.set(fu[i], fu[i + 1]);
  const atrM = new Map(), atr = (h) => { let v = atrM.get(h); if (v === undefined) atrM.set(h, v = h4Atr14FracAt(bars, h)); return v; };
  const rankM = new Map(); // the quiet filter's own rank (levelReclaimTightEvents), kept so maxRank can move; checked against it in base.mjs
  const rank = (h) => { let v = rankM.get(h); if (v !== undefined) return v; const now = atr(h); let n = 0, b = 0, e = 0;
    if (now > 0) for (let k = h - 6; k >= h - 720; k -= 6) { const x = atr(k); if (x > 0) { n++; if (x < now) b++; else if (x === now) e++; } }
    rankM.set(h, v = now > 0 && n >= 60 ? (b + e / 2) / n : null); return v; };
  const close = (d) => bars.get(d * 24 + 23)?.c ?? null;
  const vote = (d) => { const l = close(d - 1); if (l == null) return null; let v = 0; for (const n of TREND_LOOKBACKS) { const x = close(d - 1 - n); if (x == null) return null; v += Math.sign(l - x); } return v > 0 ? "LONG" : v < 0 ? "SHORT" : null; };
  return { coin, a, rows, bars, fund, atr, rank, close, vote };
}
// price at a moment: the open of the first 5-minute candle at or after it
export const openAt = (d, t) => { for (let i = (t - T0) / M5, n = d.a.length / 4; i < n; i++) if (!Number.isNaN(d.a[i * 4])) return d.a[i * 4]; return null; };
const fundSum = (d, h0, h1, sign, entry, part) => { let s = 0; for (let h = Math.floor(h0) + 1; h <= h1; h++) { const f = d.fund.get(h); if (f !== undefined) s += sign * f * ((d.bars.get(h)?.o ?? entry) / entry) * part(h); } return s; };

export const qrEvents = (d, p = {}) => { const q = { ...LEVEL, maxRank: 0.5, ...p }; return levelReclaimEvents({ candleHist: d.rows }, null, null, q).filter((e) => { const r = d.rank(e.t / H - 1); return r !== null && r <= q.maxRank; }); };
/** One Quiet runner trade on 5-minute candles. lateMs = entry that much after the signal's close. null = can't be scored, or still open at the end. */
export function qrTrade(d, t, side, atrMult = 1.2, lateMs = 0) {
  const sl = d.atr(t / H - 1) * atrMult; if (!(sl > 0) || sl > 0.2) return null;
  const A = d.a, N = A.length / 4, t0 = t + lateMs, i0 = Math.round((t0 - T0) / M5), s = side === "LONG" ? 1 : -1;
  const E = lateMs ? openAt(d, t0) : d.bars.get(t / H - 1)?.c; if (!(E > 0)) return null;
  const px = (r) => E * (1 + s * r * sl), { halfAtR, rMultiple, maxHoldH } = R_CONTRACT_RUNNER, first = px(halfAtR), last = px(rMultiple), be = E * (1 + s * 5e-4), iEnd = i0 + maxHoldH * 12;
  let stop = px(-1), off = 0, offPx = 0, offI = 0; const past = (x, lv) => s * (x - lv) >= 0;
  const done = (i, x, why) => { const r2 = s * (x / E - 1) / sl, r1 = off ? s * (offPx / E - 1) / sl : 0, exitT = T0 + i * M5;
    return { coin: d.coin, side, sig: t, t: t0, E, sl, exitT, x, why, offT: off ? T0 + offI * M5 : null, offPx, gross: off ? (r1 + r2) / 2 : r2,
      turn: (1 + (off ? (offPx + x) / 2 : x) / E) / sl, fund: fundSum(d, t0 / H, exitT / H, s, E, (h) => (off && h * H > T0 + offI * M5 ? 0.5 : 1)) / sl }; };
  for (let i = i0; i < N; i++) {
    const o = A[i * 4]; if (Number.isNaN(o)) continue;
    if (i >= iEnd) return done(i, o, off ? "HALF+TIME" : "TIME");
    const fav = s > 0 ? A[i * 4 + 1] : A[i * 4 + 2], adv = s > 0 ? A[i * 4 + 2] : A[i * 4 + 1];
    if (s * (adv - stop) <= 0) return done(i, s * (o - stop) < 0 ? o : stop, off ? "HALF+BE" : "SL");
    if (!off && past(fav, first)) { off = 1; offPx = s * (o - first) > 0 ? o : first; offI = i; stop = be; if (past(fav, last)) return done(i, s * (o - last) > 0 ? o : last, "FULL"); continue; }
    if (off && past(fav, last)) return done(i, s * (o - last) > 0 ? o : last, "FULL");
  }
  return null;
}
/** In order, one position at a time on the coin. */
export function qrRun(d, evs, atrMult = 1.2, lateMs = 0, cache = null) {
  const out = []; let busy = -1;
  for (const e of evs) { if (e.t + lateMs < busy) continue; const k = cache ? `${e.t}${e.side[0]}` : null; let x = cache?.get(k); if (x === undefined) { x = qrTrade(d, e.t, e.side, atrMult, lateMs); cache?.set(k, x); }
    if (!x) continue; busy = x.exitT; out.push(x); }
  return out;
}
/** Slow Trend through the deployed walk. lateH moves every fill (open, turn, clock) that many hours after the vote: 1 = the candles renamed an hour
 *  earlier, 24 = yesterday's vote. */
export function stRun(d, lateH = 0) {
  const sh = lateH === 24 ? 0 : lateH; let bars = d.bars;
  if (sh) { bars = new Map(); for (const [h, b] of d.bars) bars.set(h - sh, { ...b, t: b.t - sh * H }); }
  const voteOf = lateH === 24 ? (x) => d.vote(x - 1) : d.vote, c = { ...R_CONTRACT_TREND, voteOf }, out = [];
  for (const e of slowTrendEvents(d.coin, bars, null, { startMs: T0, voteOf })) {
    const h0 = e.t / H, b = bars.get(h0), E = b?.o > 0 ? b.o : bars.get(h0 - 1)?.c, w = walkTrend(bars, h0, e.side, E, c); if (!w?.done) continue;
    const s = e.side === "LONG" ? 1 : -1, sl = w.slPercent / 100, t = (h0 + sh) * H, exitT = (w.h + sh) * H + (w.reason === "SL" ? M5 : 0);
    out.push({ coin: d.coin, side: e.side, sig: e.t, t, E, sl, exitT, x: w.px, why: w.reason, gross: w.r, turn: (1 + w.px / E) / sl, fund: fundSum(d, t / H, exitT / H, s, E, () => 1) / sl });
  }
  return out;
}
export const net = (x, feeBps = 2.5, slipBps = 1) => x.gross - (feeBps + slipBps) * 1e-4 * x.turn - x.fund;
/** Account value by UTC day (R made that day, open trades marked at 00:00). Costs: half at the entry, half at the exit. */
export function daily(data, trades, fee = 2.5, slip = 1) {
  const out = new Float64Array(D1 - D0), c = (fee + slip) * 1e-4;
  for (const x of trades) {
    const d = data[x.coin], s = x.side === "LONG" ? 1 : -1, a = Math.floor(x.t / (24 * H)), z = Math.min(D1 - 1, Math.floor(x.exitT / (24 * H)));
    let prev = 0;
    for (let k = a; k < z; k++) { const T = (k + 1) * 24 * H, p = openAt(d, T) ?? x.E, off = x.offT && x.offT < T, r = s * (p / x.E - 1) / x.sl;
      const v = (off ? (r + s * (x.offPx / x.E - 1) / x.sl) / 2 : r) - c / x.sl - fundSum(d, x.t / H, T / H, s, x.E, (h) => (x.offT && h * H > x.offT ? 0.5 : 1)) / x.sl; out[k - D0] += v - prev; prev = v; }
    out[z - D0] += net(x, fee, slip) - prev;
  }
  return out;
}
export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
export const maxDD = (a) => { let e = 0, p = 0, m = 0; for (const x of a) { e += x; p = Math.max(p, e); m = Math.max(m, p - e); } return m; };
export const sharpe = (a) => { const v = sd(a); return v > 0 ? mean(a) / v * Math.sqrt(365) : 0; };
export const slice = (dy, [a, b]) => { let i = Math.max(0, a / H / 24 - D0); const j = b / H / 24 - D0; while (i < j && dy[i] === 0) i++; return Array.from(dy.slice(i, j)); };
export const inWin = (tr, [a, b]) => tr.filter((x) => x.t >= a && x.t < b);
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** 95% range of the average trade: whole 30-day blocks redrawn. */
export function ci(tr, val = net, B = 5000) {
  const m = new Map(); for (const x of tr) { const k = Math.floor(x.t / (720 * H)), g = m.get(k) || [0, 0]; g[0] += val(x); g[1]++; m.set(k, g); }
  const g = [...m.values()], r = rng(7), v = []; for (let b = 0; b < B; b++) { let s = 0, n = 0; for (let i = 0; i < g.length; i++) { const q = g[(r() * g.length) | 0]; s += q[0]; n += q[1]; } v.push(s / n); }
  v.sort((x, y) => x - y); return [v[(B * .025) | 0], v[(B * .975) | 0], v.filter((x) => x <= 0).length / B];
}
export const f2 = (x) => (x >= 0 ? "+" : "") + x.toFixed(2), pct = (x) => Math.round(x * 100) + "%";
export const loadAll = () => Object.fromEntries(COINS.map((c) => [c, load(c)]));
