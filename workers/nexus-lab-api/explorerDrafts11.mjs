// ── Explorer reads, batch 11 — DRAFTS (2026-12-18) ─────────────────────────────────────────────
// The first batch drafted under the signed pre-registration template (docs/research/prereg-template.md) and counted with
// `powerCheck.mjs --batch=11 --hurdle`. Every number below was written BEFORE any count and is not changed after it.
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades what it lists
// (explorerDrafts11.test.mjs fails if either happens). The only thing allowed to run a generator here is the COUNT-ONLY
// power check. A draft moves unchanged into the registry only when borst signs a dated registration.
//
// The batch's design brief: structurally balanced, not short-biased by construction. All three rules rank a
// MARKET-NEUTRAL quantity (the coin minus the 11-coin group's median, so a falling tape cancels out of the input) in the
// coin's OWN prior 30 days, and fire on symmetric tails (p_lo ↔ 1 − p_lo), so each side gets the same share of the
// coin's own distribution whatever the market did.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }]. They read `ctx.basket24` (relativeReversal.mjs
// basketContext, the registered 11-coin median 24h move) plus the batch's own group context `ctx.b11`, built by
// `batch11Context` from the MAIN-CARD sets only (a holdout coin is measured against the group and never joins it).
// Percentiles are mid-rank (ties count half). Each rank window walks at most 720 hours (O(n · window)).
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";

export const BATCH11 = Object.freeze({
  lookbackH: 720,      // the coin's own prior 30 days
  minHistory: 360,     // at least 360 ranked hours before anything fires
  cooldownH: 24,       // one event per coin per 24h
  // C1 basis_relative_fade
  basisMinGroup: 7,    // the group's median basis needs at least 7 of the 9 basket coins that carry basis (ARB, WLD have none)
  basisLo: 0.03,       // basis gap at or below the coin's own 3rd percentile → LONG (perp cheap vs the group)
  basisHi: 0.97,       // at or above its 97th → SHORT (perp rich vs the group)
  // C2 relative_oi_breakout
  oiMinGroup: 8,       // the group's median 24h OI change needs at least 8 of the 11
  oiMoveLo: 0.10,      // relative 24h move at or below the coin's own 10th percentile …
  oiMoveHi: 0.90,      // … or at or above its 90th …
  oiBuild: 0.80,       // … AND its relative 24h OI change at or above its own 80th → follow the relative move
  // C3 relative_strength_pullback
  rsMinGroup: 8,       // the group's median 72h move needs at least 8 of the 11
  rsLead: 0.85,        // relative 72h move ≥ its own 85th (a leader) …
  rsDip: 0.25,         // … AND relative 24h move ≤ its own 25th (dipping vs the group) → LONG; mirror (≤ 15th, ≥ 75th) → SHORT
});

// The grader's price spine (FIRST row in an hour wins), keeping the row's time and OI.
function spine(oiHist) {
  const m = new Map();
  const rows = [...(oiHist || [])].filter((p) => p && Number.isFinite(p.price) && p.price > 0 && Number.isFinite(Number(p.t)))
    .sort((a, b) => Number(a.t) - Number(b.t));
  for (const p of rows) { const h = hourBucket(p.t); if (!m.has(h)) m.set(h, { price: p.price, oi: Number(p.oi), t: Number(p.t) }); }
  return m;
}
// Flow series: the LAST row in an hour wins (sideAtHour's semantics for flow), keeping its time.
function lastByHour(points, key) {
  const m = new Map();
  const rows = [...(points || [])].filter((p) => p && Number.isFinite(Number(p[key])) && Number.isFinite(Number(p.t)))
    .sort((a, b) => Number(a.t) - Number(b.t));
  for (const p of rows) m.set(hourBucket(p.t), { v: Number(p[key]), t: Number(p.t) });
  return m;
}
const change = (sp, h, back, field) => {
  const a = sp.get(h), b = sp.get(h - back);
  if (!a || !b) return null;
  const x = a[field], y = b[field];
  return Number.isFinite(x) && Number.isFinite(y) && y > 0 && x > 0 ? { r: x / y - 1, t: Math.max(a.t, b.t) } : null;
};
const median = (xs) => { const s = [...xs].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

function groupMedian(byCoin, at, min) {
  const hours = new Set();
  for (const m of byCoin.values()) for (const h of m.keys()) hours.add(h);
  const out = new Map();
  for (const h of [...hours].sort((a, b) => a - b)) {
    const xs = [];
    for (const m of byCoin.values()) { const x = at(m, h); if (x) xs.push(x); }
    if (xs.length >= min) out.set(h, { med: median(xs.map((x) => x.r)), t: Math.max(...xs.map((x) => x.t)), n: xs.length });
  }
  return out;
}

const _ctx = new WeakMap();
/** The batch's group context from the MAIN-CARD sets only: hour → { med, t, n } for basis, 24h OI change, 72h move. */
export function batch11Context(sets, p = BATCH11) {
  if (_ctx.has(sets)) return _ctx.get(sets);
  const sp = new Map(), bs = new Map();
  for (const cs of sets || []) {
    const c = String(cs?.coin || "").toUpperCase();
    if (!BASKET_COINS.includes(c) || sp.has(c)) continue;
    sp.set(c, spine(cs.oiHist));
    const b = lastByHour(cs.basisHist, "basisPct");
    if (b.size) bs.set(c, b);
  }
  const ctx = Object.freeze({
    basis: groupMedian(bs, (m, h) => { const x = m.get(h); return x ? { r: x.v, t: x.t } : null; }, p.basisMinGroup),
    oi24: groupMedian(sp, (m, h) => change(m, h, 24, "oi"), p.oiMinGroup),
    move72: groupMedian(sp, (m, h) => change(m, h, 72, "price"), p.rsMinGroup),
  });
  _ctx.set(sets, ctx);
  return ctx;
}

// Mid-rank of xs[i] among xs[lo..i-1].
function rankOf(xs, lo, i) {
  let below = 0, equal = 0;
  for (let k = lo; k < i; k++) { if (xs[k] < xs[i]) below++; else if (xs[k] === xs[i]) equal++; }
  return (below + equal / 2) / (i - lo);
}
// Walk aligned rows { h, t, a, b? } in hour order with the 720h window + cooldown; `decide(i, lo)` → side | null.
function walk(rows, p, decide) {
  const ev = [];
  let lo = 0, last = -Infinity;
  for (let i = 0; i < rows.length; i++) {
    while (lo < i && rows[lo].h < rows[i].h - p.lookbackH) lo++;
    if (i - lo < p.minHistory || rows[i].h - last < p.cooldownH) continue;
    const side = decide(i, lo);
    if (!side) continue;
    ev.push({ t: rows[i].t, side });
    last = rows[i].h;
  }
  return ev;
}

// ── C1 basis_relative_fade ───────────────────────────────────────────────────────────────────────
// The coin's OKX spot-perp basis minus the group's median basis at the same hour, ranked in its own prior 30 days:
// ≤ 3rd percentile → LONG (its perp is unusually cheap against the group), ≥ 97th → SHORT (unusually rich). The group
// median takes the market-wide perp discount out, which is why the zero-anchored basis fade only ever fired long.
export function basisRelativeFadeEvents(cs, _pmap, ctx, p = BATCH11) {
  const g = ctx?.b11?.basis;
  if (!(g instanceof Map) || !g.size) return [];
  const b = lastByHour(cs?.basisHist, "basisPct");
  const rows = [];
  for (const h of [...b.keys()].sort((x, y) => x - y)) { const m = g.get(h); if (m) rows.push({ h, t: Math.max(b.get(h).t, m.t), a: b.get(h).v - m.med }); }
  const a = rows.map((r) => r.a);
  return walk(rows, p, (i, lo) => { const q = rankOf(a, lo, i); return q <= p.basisLo ? "LONG" : q >= p.basisHi ? "SHORT" : null; });
}

// ── C2 relative_oi_breakout ──────────────────────────────────────────────────────────────────────
// The coin's 24h move minus the group's median 24h move, AND its 24h OI change minus the group's median 24h OI change,
// each ranked in its own prior 30 days. Relative move ≥ 90th with relative OI ≥ 80th → LONG (new money behind a move
// ahead of the group); relative move ≤ 10th with relative OI ≥ 80th → SHORT. The opposite question to
// relative_reversal (which fades the 3% tails with no OI condition).
export function relativeOiBreakoutEvents(cs, _pmap, ctx, p = BATCH11) {
  const g24 = ctx?.basket24, goi = ctx?.b11?.oi24;
  if (!(g24 instanceof Map) || !(goi instanceof Map) || !g24.size || !goi.size) return [];
  const sp = spine(cs?.oiHist);
  const rows = [];
  for (const h of [...sp.keys()].sort((x, y) => x - y)) {
    const m = change(sp, h, 24, "price"), o = change(sp, h, 24, "oi"), bm = g24.get(h), bo = goi.get(h);
    if (m && o && bm && bo) rows.push({ h, t: Math.max(m.t, o.t, bm.t, bo.t), a: m.r - bm.med, b: o.r - bo.med });
  }
  const a = rows.map((r) => r.a), b = rows.map((r) => r.b);
  return walk(rows, p, (i, lo) => {
    if (rankOf(b, lo, i) < p.oiBuild) return null;
    const q = rankOf(a, lo, i);
    return q >= p.oiMoveHi ? "LONG" : q <= p.oiMoveLo ? "SHORT" : null;
  });
}

// ── C3 relative_strength_pullback ────────────────────────────────────────────────────────────────
// The coin's 72h move minus the group's median 72h move (who has led for three days), and its 24h move minus the
// group's median 24h move (who led today), each ranked in its own prior 30 days. A three-day leader that lagged the
// group today (72h ≥ 85th, 24h ≤ 25th) → LONG; a three-day laggard that led today (72h ≤ 15th, 24h ≥ 75th) → SHORT.
export function relativeStrengthPullbackEvents(cs, _pmap, ctx, p = BATCH11) {
  const g24 = ctx?.basket24, g72 = ctx?.b11?.move72;
  if (!(g24 instanceof Map) || !(g72 instanceof Map) || !g24.size || !g72.size) return [];
  const sp = spine(cs?.oiHist);
  const rows = [];
  for (const h of [...sp.keys()].sort((x, y) => x - y)) {
    const m24 = change(sp, h, 24, "price"), m72 = change(sp, h, 72, "price"), b24 = g24.get(h), b72 = g72.get(h);
    if (m24 && m72 && b24 && b72) rows.push({ h, t: Math.max(m24.t, m72.t, b24.t, b72.t), a: m72.r - b72.med, b: m24.r - b24.med });
  }
  const a = rows.map((r) => r.a), b = rows.map((r) => r.b);
  return walk(rows, p, (i, lo) => {
    const q72 = rankOf(a, lo, i);
    if (q72 >= p.rsLead) return rankOf(b, lo, i) <= p.rsDip ? "LONG" : null;
    if (q72 <= 1 - p.rsLead) return rankOf(b, lo, i) >= 1 - p.rsDip ? "SHORT" : null;
    return null;
  });
}

export const DRAFT_READS_11 = Object.freeze([
  { name: "basis_relative_fade", gen: basisRelativeFadeEvents },
  { name: "relative_oi_breakout", gen: relativeOiBreakoutEvents },
  { name: "relative_strength_pullback", gen: relativeStrengthPullbackEvents },
]);
export const DRAFT_GENS_11 = Object.freeze(Object.fromEntries(DRAFT_READS_11.map((r) => [r.name, r.gen])));
