// ── Explorer reads, batch 12 — DRAFT (2026-12-22) ──────────────────────────────────────────────
// docs/research/batch12-range-z-fade-prereg.md (UNSIGNED). range_z_fade: a coin that went nowhere for three days and has
// now stretched away from its own three-day average → bet on the way back.
// NOT registered: the scoreboard (axisbt AXES) must not import this file and nothing trades what it lists
// (explorerDrafts12.test.mjs fails if either happens). The only thing allowed to run it is the COUNT-ONLY power check
// (tools/explorers/powerCheck.mjs --batch=12 --hurdle --overlap). It moves unchanged into the registry only when borst signs.
//
// Input: cs.candleHist only. Closes only; every number is known at the close of the bar the event is stamped on.
import { hourBucket } from "../../app/lib/basisStack.mjs";

export const RANGE_Z_FADE = Object.freeze({
  windowH: 72,        // three days: the range, its average and its spread
  lookbackH: 720,     // the coin's own prior 30 days, for ranking how range-bound it is
  minHistory: 300,    // at least 300 ranked hours before anything fires
  maxEffRank: 0.40,   // "went nowhere": efficiency in the lower 40% of its own month
  z: 1.75,            // stretched: 1.75 standard deviations from the 72-hour average
  cooldownH: 24,      // one event per coin per 24h
});

/**
 * At each closed hour h with all 73 closes h−72 … h recorded:
 *   efficiency = |close(h) − close(h−72)| ÷ the sum of the 72 hourly |moves|   (0 = pure chop, 1 = a straight line)
 *   z          = (close(h) − mean of the last 72 closes) ÷ their standard deviation
 * Fires when efficiency's mid-rank in the coin's own prior 720 hours is ≤ 0.40 and |z| ≥ 1.75: z > 0 → SHORT, z < 0 → LONG.
 */
export function rangeZFadeEvents(cs, _pmap, _ctx, p = RANGE_Z_FADE) {
  const close = new Map();
  for (const c of cs?.candleHist || []) if (c && Number.isFinite(c.c) && c.c > 0) close.set(hourBucket(c.t), c.c);
  const hours = [...close.keys()].sort((a, b) => a - b);
  if (hours.length <= p.windowH) return [];
  const h0 = hours[0], n = hours[hours.length - 1] - h0 + 1;
  const C = new Float64Array(n).fill(NaN);
  for (const h of hours) C[h - h0] = close.get(h);

  // efficiency per hour, from a running count of recorded bars and a running path length
  const eff = new Float64Array(n).fill(NaN);
  const have = new Int32Array(n + 1), path = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const step = i > 0 ? Math.abs(C[i] - C[i - 1]) : 0;
    have[i + 1] = have[i] + (C[i] > 0 ? 1 : 0);
    path[i] = (i > 0 ? path[i - 1] : 0) + (step >= 0 ? step : 0); // a step across a hole adds nothing: such a window never counts
    const from = i - p.windowH;
    if (from < 0 || have[i + 1] - have[from] !== p.windowH + 1) continue;
    const walked = path[i] - path[from];
    if (walked > 0) eff[i] = Math.abs(C[i] - C[from]) / walked;
  }

  const ev = [];
  let last = -Infinity;
  for (let i = p.windowH; i < n; i++) {
    if (!(eff[i] >= 0) || i - last < p.cooldownH) continue;
    let sum = 0;
    for (let k = i - p.windowH + 1; k <= i; k++) sum += C[k];
    const mean = sum / p.windowH;
    let sq = 0;
    for (let k = i - p.windowH + 1; k <= i; k++) sq += (C[k] - mean) ** 2;
    const sd = Math.sqrt(sq / p.windowH);
    const z = sd > 0 ? (C[i] - mean) / sd : 0;
    if (!(Math.abs(z) >= p.z)) continue;
    let below = 0, equal = 0, seen = 0; // ranked only on a stretched hour: the 720-hour walk is the expensive part
    for (let k = Math.max(0, i - p.lookbackH); k < i; k++) {
      if (!(eff[k] >= 0)) continue;
      seen++;
      if (eff[k] < eff[i]) below++; else if (eff[k] === eff[i]) equal++;
    }
    if (seen < p.minHistory || !((below + equal / 2) / seen <= p.maxEffRank)) continue;
    ev.push({ t: (i + h0 + 1) * 3600000, side: z > 0 ? "SHORT" : "LONG" });
    last = i;
  }
  return ev;
}

export const DRAFT_READS_12 = Object.freeze([
  Object.freeze({ name: "range_z_fade", label: "Stretched inside a flat range: fade it", gen: rangeZFadeEvents }),
]);
export const DRAFT_GENS_12 = Object.freeze(Object.fromEntries(DRAFT_READS_12.map((r) => [r.name, r.gen])));

// The kill rule on the page: the draft is dropped when more than half its events are level_reclaim's bet already.
export const KILL_OVERLAP = Object.freeze({ with: "level_reclaim", over: 0.50 });
