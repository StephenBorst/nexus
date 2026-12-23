// ── xs_regime_momo: the strongest coin on a dip, the weakest on a bounce, whichever way BTC leans (batch 14) ─────────
// docs/research/batch14-xs-regime-momo-prereg.md. PAPER ONLY. Its fingerprint pins the events
// (app/lib/readFingerprints.mjs): a changed rule is a new name and a new registration.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }]. It ranks a coin against the main card's other ten
// (BTC is the yardstick), so it reads one extra context field, `ctx.xs`, built by `xsContext` from the 11 main-card coin
// sets and never from a holdout coin. A holdout coin is held against the same group and never joins it. No `ctx.xs` = no
// events: it never falls back to anything.
// ONE group, three users: the scoreboard (axisbt buildEvents, main card + holdout line), the brain (registeredReadLive)
// and parity (parityEvents.mjs). xsRegimeMomo.test.mjs walks it hour by hour.
//
// Input: closes of CLOSED hourly candles, and the funding row recorded during the hour that just closed. An hour with any
// of the ten coins unreadable has no ranking, so the brain can never act on a ranking the scoreboard won't see.
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";
import { hourMap, trend4hByHour } from "./explorerReads.mjs";

export const XS_REGIME_MOMO = Object.freeze({
  windowH: 72,        // three days: the move, and the hourly volatility it is measured in
  topN: 3,            // the strongest three (or weakest three) of the ten ranked coins
  pullH: 6,           // the dip or bounce: the coin's last six hours
  pullSd: 0.75,       // at least three quarters of a normal six-hour move against the direction we take
  fundLookbackH: 720, // funding is ranked in the coin's own prior 30 days
  fundMinHistory: 360,
  fundCrowded: 0.8,   // no long at or above its own 80th percentile, no short at or below its 20th
  cooldownH: 24,      // one event per coin per 24h
});
/** The ten coins that are ranked. BTC is what they are measured against. */
export const XS_COINS = Object.freeze(BASKET_COINS.filter((c) => c !== "BTC"));
/** The registered reads that need the group in their context (the brain + parity load the 11 coins for these only). */
export const XS_READS = Object.freeze(["xs_regime_momo"]);

/** Closes by hour as a dense array, with running sums so any window's volatility is one subtraction. */
function tapeOf(candleHist, windowH) {
  const close = new Map();
  for (const c of candleHist || []) if (c && Number.isFinite(c.c) && c.c > 0) close.set(hourBucket(c.t), c.c);
  if (!close.size) return null;
  let h0 = Infinity, h1 = -Infinity;
  for (const h of close.keys()) { if (h < h0) h0 = h; if (h > h1) h1 = h; }
  const n = h1 - h0 + 1, C = new Float64Array(n).fill(NaN);
  for (const [h, c] of close) C[h - h0] = c;
  const S = new Float64Array(n + 1), Q = new Float64Array(n + 1), N = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const r = i > 0 ? Math.log(C[i] / C[i - 1]) : NaN, ok = Number.isFinite(r);
    S[i + 1] = S[i] + (ok ? r : 0); Q[i + 1] = Q[i] + (ok ? r * r : 0); N[i + 1] = N[i] + (ok ? 1 : 0);
  }
  /** One hour's volatility over the window ending at h, or null unless every step in it was recorded. */
  const sdAt = (h) => {
    const i = h - h0, from = i - windowH;
    if (from < 0 || i >= n || N[i + 1] - N[from + 1] !== windowH) return null;
    const mean = (S[i + 1] - S[from + 1]) / windowH, v = (Q[i + 1] - Q[from + 1]) / windowH - mean * mean;
    return v > 1e-16 ? Math.sqrt(v) : null;
  };
  return { h0, h1, sdAt, moveAt: (h, k) => Math.log(C[h - h0] / C[h - h0 - k]) };
}
/** Strength: the coin's three-day move minus BTC's, in the coin's own three-day volatility. null = unreadable. */
function strengthAt(tape, btc, h, p) {
  const sd = tape?.sdAt(h);
  if (sd == null) return null;
  const s = (tape.moveAt(h, p.windowH) - btc.moveAt(h, p.windowH)) / (sd * Math.sqrt(p.windowH));
  return Number.isFinite(s) ? s : null;
}

const _ctx = new WeakMap();
/**
 * The group's line by hour, from the MAIN-CARD coin sets only (any other set passed in is ignored). BTC up → the third
 * strongest coin's strength; BTC down → the third weakest's. hour → { trend, line }. Built once per sets array.
 */
export function xsContext(sets, p = XS_REGIME_MOMO) {
  if (p === XS_REGIME_MOMO && _ctx.has(sets)) return _ctx.get(sets);
  const by = new Map();
  for (const cs of sets || []) { const c = String(cs?.coin || "").toUpperCase(); if (BASKET_COINS.includes(c) && !by.has(c)) by.set(c, cs.candleHist); }
  const btc = tapeOf(by.get("BTC"), p.windowH), tapes = XS_COINS.map((c) => tapeOf(by.get(c), p.windowH)), lines = new Map();
  if (btc && tapes.every(Boolean)) {
    const trends = trend4hByHour(hourMap(by.get("BTC")));
    for (let h = btc.h0 + p.windowH; h <= btc.h1; h++) {
      const trend = trends.get(h);
      if (!trend) continue;
      const s = tapes.map((t) => strengthAt(t, btc, h, p));
      if (s.some((x) => x == null)) continue;
      s.sort((a, b) => a - b);
      lines.set(h, { trend, line: trend === "UP" ? s[s.length - p.topN] : s[p.topN - 1] });
    }
  }
  const out = Object.freeze({ xs: Object.freeze({ btc, lines }) });
  if (p === XS_REGIME_MOMO && sets) _ctx.set(sets, out);
  return out;
}

/** The coin's funding by hour: the last row recorded in that hour. */
function fundingByHour(oiHist) {
  const m = new Map();
  for (const r of [...(oiHist || [])].sort((a, b) => Number(a?.t) - Number(b?.t))) if (r && Number.isFinite(r.funding)) m.set(hourBucket(r.t), r.funding);
  return m;
}

/**
 * At the close of each hour. BTC's 4h trend UP: LONG when the coin is one of the three strongest and has dipped at least
 * three quarters of a normal six-hour move. DOWN: SHORT when it is one of the three weakest and has bounced as much. Skipped when its funding
 * says that side is already crowded, or can't be read. Stamped at the close. 24h cooldown per coin.
 */
export function xsRegimeMomoEvents(cs, _pmap, ctx, p = XS_REGIME_MOMO) {
  const btc = ctx?.xs?.btc, lines = ctx?.xs?.lines;
  if (!btc || !(lines instanceof Map) || !lines.size || String(cs?.coin || "").toUpperCase() === "BTC") return [];
  const tape = tapeOf(cs?.candleHist, p.windowH);
  if (!tape) return [];
  const funding = fundingByHour(cs.oiHist), ev = [];
  let last = -Infinity;
  for (let h = tape.h0 + p.windowH; h <= tape.h1; h++) {
    const g = lines.get(h);
    if (!g || h - last < p.cooldownH) continue;
    const s = strengthAt(tape, btc, h, p);
    if (s == null) continue;
    const up = g.trend === "UP", pull = tape.moveAt(h, p.pullH) / (tape.sdAt(h) * Math.sqrt(p.pullH));
    if (!(up ? s >= g.line && pull <= -p.pullSd : s <= g.line && pull >= p.pullSd)) continue;
    const f = funding.get(h);
    if (f == null) continue;
    let below = 0, equal = 0, seen = 0; // ranked only once everything else holds: the 720-hour walk is the expensive part
    for (let k = h - p.fundLookbackH; k < h; k++) { const x = funding.get(k); if (x == null) continue; seen++; if (x < f) below++; else if (x === f) equal++; }
    if (seen < p.fundMinHistory) continue;
    const rank = (below + equal / 2) / seen;
    if (up ? rank >= p.fundCrowded : rank <= 1 - p.fundCrowded) continue;
    ev.push({ t: (h + 1) * 3600000, side: up ? "LONG" : "SHORT" });
    last = h;
  }
  return ev;
}
