// ── basis_relative_fade: the coin's basis vs the group's (batch 11, REGISTERED) ──────────────────────────────────────
// docs/research/batch11-basis-relative-fade-prereg.md, SIGNED by borst (PR #764, 2026-12-18; no overlap pair with
// funding_basis_split). The rule moved UNCHANGED from batch 11's drafts file (explorerDrafts11.mjs, C1); its fingerprint
// pins the events (app/lib/readFingerprints.mjs). A changed rule after this is a new name and a new registration.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }]. Like relative_reversal it needs the whole main
// card at once, so it reads one extra context field, `ctx.basisGroup` (built by `basisGroupContext` from the NINE
// main-card coins that carry basis, never from a holdout coin): hour → { med, t, n }. A holdout coin is measured against
// that same median and never joins it. No group in ctx = no events (never a fallback).
// ONE group, three users: the scoreboard (axisbt buildEvents, main card + holdout line), the brain (registeredReadLive,
// with `asOf`, below) and parity (parityEvents.mjs). basisRelativeFade.test.mjs walks it hour by hour across all three.
// Percentiles are mid-rank (ties count half). The rank window walks at most 720 hours (O(n · window)).
import { hourBucket } from "../../app/lib/basisStack.mjs";

// The group: the main-card basket (relativeReversal.mjs BASKET_COINS) less ARB and WLD, which have no recorded basis
// (FLOW_COINS records basis for RECORDED_COINS + the holdout only). The page: "Of these, ARB and WLD have no recorded basis,
// so nine carry it … at least 7 of the 9". Named here so a basis series added for ARB or WLD later can never join the
// group without a new registration. Pinned to BASKET_COINS and RECORDED_COINS by test.
export const BASIS_GROUP_COINS = Object.freeze(["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "AVAX", "LINK", "HYPE"]);

// The signed page's numbers (the draft's BATCH11 C1 fields + the shared ones, unchanged).
export const BASIS_RELATIVE_FADE = Object.freeze({
  lookbackH: 720,      // the coin's own prior 30 days
  minHistory: 360,     // at least 360 ranked hours before anything fires
  cooldownH: 24,       // one event per coin per 24h
  basisMinGroup: 7,    // the group's median basis needs at least 7 of the 9 basis coins
  basisLo: 0.03,       // basis gap at or below the coin's own 3rd percentile → LONG (perp cheap vs the group)
  basisHi: 0.97,       // at or above its 97th → SHORT (perp rich vs the group)
});

// A basis:hist row belongs to hour bucket hourBucket(t) = round(t / 1h), so bucket h takes rows written from h − 30 min up
// to h + 30 min. From h + 30 min no row can join bucket h. The LAST row in an hour wins (flow semantics), so unlike the
// oi:hist spine (FIRST row wins) an early read of the hour is never safe: a later row in the same bucket would replace
// it. The brain therefore acts on an hour only once it is closed. Pinned to hourBucket by basisRelativeFade.test.mjs.
export const BASIS_ROW_FINAL_MS = 30 * 60000;
/** The rows of hours that are closed at `asOf` (the brain's view: an hour it may act on can't change any more). */
export function finalBasisRows(rows, asOf) {
  return (rows || []).filter((p) => p && Number.isFinite(Number(p.t)) && hourBucket(p.t) * 3600000 + BASIS_ROW_FINAL_MS <= asOf);
}

// Flow series: the LAST row in an hour wins (sideAtHour's semantics for flow), keeping its time.
function lastByHour(points, key) {
  const m = new Map();
  const rows = [...(points || [])].filter((p) => p && Number.isFinite(Number(p[key])) && Number.isFinite(Number(p.t)))
    .sort((a, b) => Number(a.t) - Number(b.t));
  for (const p of rows) m.set(hourBucket(p.t), { v: Number(p[key]), t: Number(p.t) });
  return m;
}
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

const _group = new WeakMap();
/**
 * The group's median basis by hour, from the nine basis coins' sets only (any other set passed in is ignored, so a
 * holdout coin, ARB or WLD can never join it). hour → { med, t, n }: t = the latest row time the median used.
 * Built once per sets array (scoreboard + parity). `asOf` (the brain only, registeredReadLive.mjs): only hours closed at
 * that moment (finalBasisRows), so the brain never acts on a median the scoreboard won't see. It never changes a
 * closed hour's median.
 */
export function basisGroupContext(sets, p = BASIS_RELATIVE_FADE, { asOf = null } = {}) {
  if (asOf == null && _group.has(sets) && p === BASIS_RELATIVE_FADE) return _group.get(sets);
  const bs = new Map();
  for (const cs of sets || []) {
    const c = String(cs?.coin || "").toUpperCase();
    if (!BASIS_GROUP_COINS.includes(c) || bs.has(c)) continue;
    const b = lastByHour(asOf == null ? cs.basisHist : finalBasisRows(cs.basisHist, asOf), "basisPct");
    if (b.size) bs.set(c, b);
  }
  const ctx = Object.freeze({
    basisGroup: groupMedian(bs, (m, h) => { const x = m.get(h); return x ? { r: x.v, t: x.t } : null; }, p.basisMinGroup),
  });
  if (asOf == null && p === BASIS_RELATIVE_FADE) _group.set(sets, ctx);
  return ctx;
}

// Mid-rank of xs[i] among xs[lo..i-1].
function rankOf(xs, lo, i) {
  let below = 0, equal = 0;
  for (let k = lo; k < i; k++) { if (xs[k] < xs[i]) below++; else if (xs[k] === xs[i]) equal++; }
  return (below + equal / 2) / (i - lo);
}
// Walk aligned rows { h, t, a } in hour order with the 720h window + cooldown; `decide(i, lo)` → side | null.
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

// ── basis_relative_fade ─────────────────────────────────────────────────────────────────────────────────────────────
// The coin's OKX spot-perp basis minus the group's median basis at the same hour, ranked in its own prior 30 days:
// ≤ 3rd percentile → LONG (its perp is unusually cheap against the group), ≥ 97th → SHORT (unusually rich). The group
// median takes the market-wide perp discount out, which is why the zero-anchored basis fade only ever fired long.
// Stamped at the later of the coin's row and the group's latest row. Traded OUTRIGHT on the frozen R contract.
export function basisRelativeFadeEvents(cs, _pmap, ctx, p = BASIS_RELATIVE_FADE) {
  const g = ctx?.basisGroup;
  if (!(g instanceof Map) || !g.size) return [];
  const b = lastByHour(cs?.basisHist, "basisPct");
  const rows = [];
  for (const h of [...b.keys()].sort((x, y) => x - y)) { const m = g.get(h); if (m) rows.push({ h, t: Math.max(b.get(h).t, m.t), a: b.get(h).v - m.med }); }
  const a = rows.map((r) => r.a);
  return walk(rows, p, (i, lo) => { const q = rankOf(a, lo, i); return q <= p.basisLo ? "LONG" : q >= p.basisHi ? "SHORT" : null; });
}

/** The registered reads that need the basis group in their context (the brain + parity load the nine coins for these). */
export const BASIS_GROUP_READS = Object.freeze(["basis_relative_fade"]);
