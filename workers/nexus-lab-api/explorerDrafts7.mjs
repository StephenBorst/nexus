// ── Explorer reads, batch 7 — DRAFTS (2026-12-05) ───────────────────────────────────────────────
// docs/research/explorer-drafts-7.md (the batch page; one prereg page a read once borst picks). borst 2026-12-05:
// "Propose 4–6 candidates with power checks from the data we already record, and I'll pick the survivors to sign.
// Prioritize: Smart Money + Funding / OI combinations …; regime-aligned / 4h 20-EMA gated setups …; spot CVD /
// spot-perp basis divergences where spot leads a flat or crowded perp book; post-macro release continuation or fade
// candidates if the sample size supports a power check."
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades these
// (explorerDrafts7.test.mjs fails if either happens). The only thing allowed to run a generator here is the COUNT-ONLY
// power check (tools/explorers/powerCheck.mjs --batch=7): event counts, never a return, a hit rate or an R. A draft
// moves UNCHANGED into explorerReads.mjs only when borst signs its page; a changed rule after that is a new name.
// Every rule below was written before any count was taken.
//
// Generator shape as explorerReads.mjs: (cs, pmap, ctx) → [{ t, side }], decided on data up to and including the
// deciding bar / row. Candle reads stamp the event at the deciding bar's CLOSE (bar open + 1h); oi:hist / sm:hist /
// basis:hist reads at the row's own time. Percentiles are mid-rank (ties count half), as in every batch before this
// one. Every window walks a fixed number of hours per hour (O(n · window)), per the scoreboard's CPU rule.
import { hourBucket } from "../../app/lib/basisStack.mjs";

const H = 3600000;
const DAY_H = 24;
const MONTH_H = 30 * DAY_H;

// last row per hour wins (the grader's same-hour semantics); keys = hour buckets as explorerReads' byHour
function byHour(rows, ok) {
  const m = new Map();
  for (const r of [...(rows || [])].sort((a, b) => Number(a.t) - Number(b.t))) if (r && ok(r)) m.set(hourBucket(r.t), r);
  return m;
}
const oiMap = (oiHist) => byHour(oiHist, (p) => Number.isFinite(Number(p.price)) && Number(p.price) > 0);
// Mid-rank of x among vals[lo..hi) (ties count half). null on an empty window.
function rankIn(vals, lo, hi, x) {
  const n = hi - lo;
  if (n <= 0) return null;
  let below = 0, equal = 0;
  for (let k = lo; k < hi; k++) { const v = vals[k]; if (v < x) below++; else if (v === x) equal++; }
  return (below + equal / 2) / n;
}
// hour → value where finite, as parallel sorted arrays; and each index's prior-window start (a sliding pointer).
function series(hours, f) {
  const hs = [], vs = [];
  for (const h of hours) { const v = f(h); if (Number.isFinite(v)) { hs.push(h); vs.push(v); } }
  return { hs, vs };
}
function windowStarts(hs, lookbackH) {
  const lo = new Array(hs.length);
  let p = 0;
  for (let i = 0; i < hs.length; i++) { while (p < i && hs[p] < hs[i] - lookbackH) p++; lo[i] = p; }
  return lo;
}
// The funding rank at each oi:hist hour vs the coin's own prior 30 days (≥ minHistory rows). hour → rank.
function fundingRanks(om, lookbackH, minHistory) {
  const hours = [...om.keys()].sort((a, b) => a - b);
  const fd = series(hours, (h) => { const f = Number(om.get(h).funding); return Number.isFinite(f) ? f : NaN; });
  const lo = windowStarts(fd.hs, lookbackH);
  const out = new Map();
  for (let i = 0; i < fd.hs.length; i++) if (i - lo[i] >= minHistory) out.set(fd.hs[i], rankIn(fd.vs, lo[i], i, fd.vs[i]));
  return out;
}
// ── C1 · spot_lead_basis (spot leads a flat perp, read on the basis) ──────────────────────────────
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

// ── C2 · spot_buys_crowded_perp (spot CVD against a crowded perp) ─────────────────────────────────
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

// D · post-macro continuation / fade: NOT drafted (explorer-drafts-7.md § D). Our release record starts 2026-12-04;
// a power check on ~6–10 high-impact US releases a month, the same release on every coin, can't reach the bar's 100
// independent events in a year. The regime tags already mark every paper entry inside a release window (regime.mjs),
// so a later study can split the paper runs by it without a new read.

// Settled 2026-12-06 (borst): smart_vs_crowd, smart_quiet_build, trend_pullback_reclaim, trend_aligned_breakout KILLED
// (their pages stay as the record; bodies in git history). The two signed reads stay here until their registration PRs
// move them UNCHANGED into explorerReads.mjs.
export const DRAFT_READS_7 = Object.freeze([
  { name: "spot_lead_basis", label: "Spot leads a flat perp (basis 4h change)", gen: spotLeadBasisEvents, needs: ["basisHist", "oiHist"] },
  { name: "spot_buys_crowded_perp", label: "Spot buying into a crowded perp", gen: spotBuysCrowdedPerpEvents, needs: ["spotCvdHist", "oiHist"] },
]);
export const DRAFT_GENS_7 = Object.freeze(Object.fromEntries(DRAFT_READS_7.map((r) => [r.name, r.gen])));
