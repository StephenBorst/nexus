// ── relative_reversal: the coin vs the 11-coin group (batch 10, REGISTERED) ─────────────────────────────────────
// docs/research/batch10-relative-reversal-prereg.md, SIGNED by borst in session 2026-12-18 ("Signed as written. Keep the
// overlap pairs to oi_div_reversal and oi_div_reversal_4h"). The rule moved UNCHANGED from batch 10's drafts file (now
// empty); its fingerprint pins the events (app/lib/readFingerprints.mjs). A changed rule
// after this is a new name and a new registration.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }]. This read needs the WHOLE main card at once,
// so it reads one extra context field, `ctx.basket24` (built by `basketContext` from the 11 main-card coin sets, never
// from a holdout coin): hour → { med, t, n }. A holdout coin is measured against that same 11-coin median and never
// joins it. No basket in ctx = no events (it never falls back to anything).
// ONE basket, three users: the scoreboard (axisbt buildEvents, main card + holdout line), the brain (registeredReadLive,
// with `asOf`, below) and parity (parityEvents.mjs). relativeReversal.test.mjs walks it hour by hour across all three.
// Percentiles are mid-rank (ties count half), as in every batch. The rank window walks at most 720 hours per hour
// (O(n · window)), per the scoreboard's CPU rule.
import { hourBucket } from "../../app/lib/basisStack.mjs";

// The 11 main-card coins (the scoreboard's main card: index.js's coin list without the holdout SUI). Pinned by test.
// The basket reads only their oi:hist price spine.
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

// An oi:hist row for hour bucket h is written only in h's first half-hour (brain logic.mjs oiSnapshotDue: minute < 30,
// one row a bucket), so by h + 30 min the bucket can't change. Pinned to oiSnapshotDue by relativeReversal.test.mjs.
export const OI_ROW_FINAL_MS = 30 * 60000;

const _basket = new WeakMap();
/**
 * The 11-coin basket's median 24h move by hour, from the MAIN-CARD coin sets only (any other set passed in is ignored,
 * so a holdout coin can never join it). hour → { med, t, n }: t = the latest row time the median used (decision time).
 * Built once per sets array.
 *
 * `asOf` (the brain only, registeredReadLive.mjs): the hours the brain may act on at that moment. An hour counts once it
 * is FINAL: every basket coin that has its row 24h earlier also has its row for this hour, or the hour's rows can no
 * longer be written (h + OI_ROW_FINAL_MS). Before that the median could still move when a late coin's row lands, so
 * the brain waits instead of firing on a median the scoreboard will never see. It never changes a median: a final
 * hour's value is the scoreboard's (asOf omitted = every hour, as the scoreboard and parity read it).
 */
export function basketContext(sets, p = RELATIVE_REVERSAL, { asOf = null } = {}) {
  if (asOf == null && _basket.has(sets) && p === RELATIVE_REVERSAL) return _basket.get(sets);
  const byCoin = new Map();
  for (const cs of sets || []) { const c = String(cs?.coin || "").toUpperCase(); if (BASKET_COINS.includes(c) && !byCoin.has(c)) byCoin.set(c, spine(cs.oiHist)); }
  const hours = new Set();
  for (const sp of byCoin.values()) for (const h of sp.keys()) hours.add(h);
  const basket24 = new Map();
  for (const h of [...hours].sort((a, b) => a - b)) {
    const ms = [];
    let open = false;
    for (const sp of byCoin.values()) {
      const m = moveAt(sp, h, p.retH);
      if (m) ms.push(m);
      else if (asOf != null && sp.has(h - p.retH) && !sp.has(h)) open = true; // this coin's row for h may still land
    }
    if (open && asOf < h * 3600000 + OI_ROW_FINAL_MS) continue;
    if (ms.length < p.minBasket) continue;
    basket24.set(h, { med: median(ms.map((m) => m.r)), t: Math.max(...ms.map((m) => m.t)), n: ms.length });
  }
  const ctx = Object.freeze({ basket24 });
  if (asOf == null && p === RELATIVE_REVERSAL) _basket.set(sets, ctx);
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

/** The registered reads that need the basket in their context (the brain + parity load the 11 coins for these only). */
export const BASKET_READS = Object.freeze(["relative_reversal"]);
