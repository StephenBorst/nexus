// ── Explorer read, batch 10 — DRAFT (2026-12-18) ────────────────────────────────────────────────
// docs/research/batch10-relative-reversal-prereg.md (UNSIGNED). borst 2026-12-18: "C1 (relative_reversal) is the one …
// Draft C1 on the frozen outright contract." Found by a count-only scan for a read that is not a disguised bear-market
// short: it asks which coin moved AGAINST the group, not which way the market moved.
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades it
// (explorerDrafts10.test.mjs fails if either happens). The only thing allowed to run the generator is the COUNT-ONLY
// power check (tools/explorers/powerCheck.mjs --batch=10): event counts, never a return, a hit rate or an R. It moves
// UNCHANGED into explorerReads.mjs only when borst signs its page; a changed rule after that is a new name.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }]. This read needs the WHOLE main card at once,
// so it reads one extra context field, `ctx.basket24` (built once per build by `basketContext` from the 11 main-card
// coin sets, never from a holdout coin): hour → { med, t, n }. A holdout coin is measured against that same 11-coin
// median and never joins it. No basket in ctx = no events (it never falls back to anything).
// Percentiles are mid-rank (ties count half), as in every batch. The rank window walks at most 720 hours per hour
// (O(n · window)), per the scoreboard's CPU rule.
import { hourBucket } from "../../app/lib/basisStack.mjs";

// The 11 main-card coins (the scoreboard's main card: index.js's coin list without the holdout SUI). Pinned by test.
export const BASKET_COINS = Object.freeze(["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "WLD"]);

export const RELATIVE_REVERSAL = Object.freeze({
  retH: 24,          // the move: price at hour h vs hour h − 24, from the coin's oi:hist price spine
  minBasket: 8,      // the basket median needs at least 8 of the 11 coins with both rows
  lookbackH: 720,    // the coin's own prior 30 days of relative moves
  minHistory: 360,   // at least 360 of them before anything is ranked
  lo: 0.03,          // relative move at or below the coin's own 3rd percentile → LONG
  hi: 0.97,          // at or above its own 97th percentile → SHORT
  cooldownH: 24,     // one event per coin per 24h
});

// The price spine as the grader reads it (basisStack.priceByHour: FIRST row in an hour wins), keeping that row's time.
function spine(oiHist) {
  const m = new Map();
  const rows = [...(oiHist || [])].filter((p) => p && Number.isFinite(p.price) && p.price > 0 && Number.isFinite(Number(p.t)))
    .sort((a, b) => Number(a.t) - Number(b.t));
  for (const p of rows) { const h = hourBucket(p.t); if (!m.has(h)) m.set(h, { price: p.price, t: Number(p.t) }); }
  return m;
}
// The coin's 24h move at hour h: { r, t } where t = the later of the two rows' times (when it was known). null if a row is missing.
function moveAt(sp, h, retH) {
  const a = sp.get(h), b = sp.get(h - retH);
  return a && b ? { r: a.price / b.price - 1, t: Math.max(a.t, b.t) } : null;
}
const median = (xs) => { const s = [...xs].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

const _basket = new WeakMap();
/**
 * The 11-coin basket's median 24h move by hour, from the MAIN-CARD coin sets only (any other set passed in is ignored,
 * so a holdout coin can never join it). hour → { med, t, n }: t = the latest row time the median used (decision time).
 * Built once per sets array.
 */
export function basketContext(sets, p = RELATIVE_REVERSAL) {
  if (_basket.has(sets) && p === RELATIVE_REVERSAL) return _basket.get(sets);
  const byCoin = new Map();
  for (const cs of sets || []) { const c = String(cs?.coin || "").toUpperCase(); if (BASKET_COINS.includes(c) && !byCoin.has(c)) byCoin.set(c, spine(cs.oiHist)); }
  const hours = new Set();
  for (const sp of byCoin.values()) for (const h of sp.keys()) hours.add(h);
  const basket24 = new Map();
  for (const h of [...hours].sort((a, b) => a - b)) {
    const ms = [];
    for (const sp of byCoin.values()) { const m = moveAt(sp, h, p.retH); if (m) ms.push(m); }
    if (ms.length < p.minBasket) continue;
    basket24.set(h, { med: median(ms.map((m) => m.r)), t: Math.max(...ms.map((m) => m.t)), n: ms.length });
  }
  const ctx = Object.freeze({ basket24 });
  if (p === RELATIVE_REVERSAL) _basket.set(sets, ctx);
  return ctx;
}

// ── relative_reversal (the coin vs the group) ─────────────────────────────────────────────────────
// At each hour h: the coin's 24h move minus the 11-coin basket's median 24h move. When that gap ranks at or below the
// coin's own 3rd percentile of the prior 30 days (≥ 360 hours) → LONG (it fell behind the group); at or above its 97th
// → SHORT (it ran ahead). Stamped at the later of the coin's row and the basket's latest row. Cooldown 24h per coin.
// The claim: a coin pushed to an extreme against its own group snaps back toward it. Traded OUTRIGHT on the frozen R
// contract (one leg), so its longs still carry the market's own move: see the page's "Outright contract" section.
export function relativeReversalEvents(cs, _pmap, ctx, p = RELATIVE_REVERSAL) {
  const basket = ctx?.basket24;
  if (!(basket instanceof Map) || !basket.size) return [];
  const sp = spine(cs?.oiHist);
  if (!sp.size) return [];
  const hs = [], vs = [], ts = [];
  for (const h of [...sp.keys()].sort((a, b) => a - b)) {
    const m = moveAt(sp, h, p.retH), b = basket.get(h);
    if (!m || !b) continue;
    hs.push(h); vs.push(m.r - b.med); ts.push(Math.max(m.t, b.t));
  }
  const ev = [];
  let lo = 0, last = -Infinity;
  for (let i = 0; i < hs.length; i++) {
    while (lo < i && hs[lo] < hs[i] - p.lookbackH) lo++;
    const n = i - lo;
    if (n < p.minHistory) continue;
    if (hs[i] - last < p.cooldownH) continue;
    let below = 0, equal = 0;
    for (let k = lo; k < i; k++) { if (vs[k] < vs[i]) below++; else if (vs[k] === vs[i]) equal++; }
    const q = (below + equal / 2) / n;
    const side = q <= p.lo ? "LONG" : q >= p.hi ? "SHORT" : null;
    if (!side) continue;
    ev.push({ t: ts[i], side });
    last = hs[i];
  }
  return ev;
}

export const DRAFT_READS_10 = Object.freeze([
  Object.freeze({ name: "relative_reversal", label: "Coin pushed to an extreme against the 11-coin group, faded", gen: relativeReversalEvents, needs: ["oiHist", "basket24"] }),
]);
export const DRAFT_GENS_10 = Object.freeze(Object.fromEntries(DRAFT_READS_10.map((r) => [r.name, r.gen])));
