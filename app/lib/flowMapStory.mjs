// app/lib/flowMapStory.mjs
// Pure helpers for FlowMap visual storytelling and label placement.
// Strict neutrality: factual description only, zero directional advice or hype.

/**
 * @typedef {Object} FlowPoint
 * @property {string} coin
 * @property {string | null} quadrant - "NEW_LONGS" | "SHORT_COVERING" | "NEW_SHORTS" | "LONG_LIQUIDATION" | null
 * @property {number} [where]
 */

/**
 * @typedef {Object} SegmentSummary
 * @property {string} id
 * @property {string} label
 * @property {number} count
 * @property {number} pct
 */

/**
 * @typedef {Object} FlowStory
 * @property {string} text - 1-line factual summary
 * @property {SegmentSummary[]} segments - distribution for horizontal skew bar
 * @property {number} total
 * @property {number} moved
 */

import { FLOW_DEFAULT_WINDOW, flowWindowId } from "./flowWindow.mjs";

const QUAD_ORDER = [
  { id: "NEW_LONGS", shortLabel: "adding longs", label: "New longs" },
  { id: "SHORT_COVERING", shortLabel: "short-covering", label: "Short covering" },
  { id: "NEW_SHORTS", shortLabel: "new shorts", label: "New shorts" },
  { id: "LONG_LIQUIDATION", shortLabel: "long liquidation", label: "Long liquidation" },
];

/**
 * Returns a crisp, strictly factual 1-line summary of current flow and segment counts/percentages for the skew bar.
 * @param {Array<{ quadrant?: string | null }>} points
 * @param {string} [windowId] "1h" | "4h" | "24h"; only the all-flat line names it; anything else is 4h
 * @returns {FlowStory}
 */
export function flowStorySummary(points, windowId = FLOW_DEFAULT_WINDOW) {
  const w = flowWindowId(windowId);
  const pts = Array.isArray(points) ? points : [];
  const counts = { NEW_LONGS: 0, SHORT_COVERING: 0, NEW_SHORTS: 0, LONG_LIQUIDATION: 0 };
  let moved = 0;

  for (const p of pts) {
    if (p && p.quadrant && p.quadrant in counts) {
      counts[p.quadrant] += 1;
      moved += 1;
    }
  }

  const segments = QUAD_ORDER.map((q) => {
    const count = counts[q.id];
    const pct = moved > 0 ? Math.round((count / moved) * 100) : 0;
    return { id: q.id, label: q.label, shortLabel: q.shortLabel, count, pct };
  });

  if (moved === 0) {
    return {
      text: `All markets flat over the last ${w}`,
      segments,
      total: pts.length,
      moved: 0,
    };
  }

  // Active phrase: e.g. "5 adding longs · 3 short-covering · 2 new shorts · 0 long liquidation"
  const parts = segments.map((s) => `${s.count} ${s.shortLabel}`);
  const text = parts.join(" · ");

  return {
    text,
    segments,
    total: pts.length,
    moved,
  };
}

/**
 * @typedef {Object} PositionedPoint
 * @property {string} coin
 * @property {number} x
 * @property {number} y
 */

/**
 * @typedef {Object} Box
 * @property {number} x0
 * @property {number} x1
 * @property {number} y0
 * @property {number} y1
 */

/**
 * Lightweight deterministic collision-avoidance pass that places / nudges coin labels.
 * Tries discrete positions around the point (a near ring, then on desktop a far ring, then a bounded third ring), penalizing overlap with previously placed labels and every point's own mark.
 * The third ring (2026-12-21) exists for a tight cluster against the plot corner (LINK / SOL / DOGE): when the near and far rings are all blocked it walks 12 angles at 3 growing radii (max ~52px out) before falling back to the least-overlap spot.
 * @param {Array<{ coin: string, x: number, y: number, r?: number }>} pts `r` = half-size of the point's own mark (default 7; a paper-read diamond passes 8), kept clear of every label
 * @param {Box} box
 * @param {{ strict?: boolean, keep?: string | null }} [opts] `strict` (phone, 2026-12-15) = only a collision-free spot counts:
 *   a crowded point gets NO label (never one on top of another), except the coin named in `keep` (the selected one), which
 *   still takes the least-bad spot. Default (desktop) is unchanged.
 * @returns {Map<string, { x: number, y: number, anchor: "start" | "end" | "middle" }>}
 */
export function nudgeFlowLabels(pts, box, opts = {}) {
  const out = new Map();
  if (!Array.isArray(pts) || pts.length === 0) return out;

  const CH_W = 5.8;
  const LH = 11;
  const radius = (pt) => (Number.isFinite(pt?.r) ? pt.r : 7);
  // every point's own mark is an obstacle: a dot is ~7px either way, a paper-read diamond ~8 (its half-diagonal)
  const taken = pts.map((pt) => { const r = radius(pt); return [pt.x - r, pt.y - r, pt.x + r, pt.y + r]; });
  const hit = (r) => taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
  const area = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inBox = (r, m) => !(r[0] < box.x0 + m || r[2] > box.x1 - m || r[1] < box.y0 + m || r[3] > box.y1 - m);
  // A label must clear the plot border by this much to be a first-choice spot (was 1: a ticker such as XRP rested on the frame). The last-resort pass below still allows 0.
  const EDGE = 4;

  for (const pt of pts) {
    if (!pt || !pt.coin) continue;
    const w = pt.coin.length * CH_W;
    const d = radius(pt) + 2; // clear of the mark; 9 for a plain dot, as before
    const near = [
      { x: pt.x + d, y: pt.y + 3.5, anchor: "start" },
      { x: pt.x - d, y: pt.y + 3.5, anchor: "end" },
      { x: pt.x, y: pt.y - d, anchor: "middle" },
      { x: pt.x, y: pt.y + d + 7, anchor: "middle" },
      { x: pt.x + d - 1, y: pt.y - 7, anchor: "start" },
      { x: pt.x - d + 1, y: pt.y + 14, anchor: "end" },
      { x: pt.x + d + 3, y: pt.y - 12, anchor: "start" },
      { x: pt.x - d - 3, y: pt.y - 12, anchor: "end" },
    ];
    // A second ring, one label further out: desktop only (a phone would rather drop a crowded label than float it away from its dot).
    const far = [
      { x: pt.x + d + 10, y: pt.y + 3.5, anchor: "start" },
      { x: pt.x - d - 10, y: pt.y + 3.5, anchor: "end" },
      { x: pt.x, y: pt.y - d - 11, anchor: "middle" },
      { x: pt.x, y: pt.y + d + 18, anchor: "middle" },
      { x: pt.x + d + 6, y: pt.y + 16, anchor: "start" },
      { x: pt.x - d - 6, y: pt.y + 16, anchor: "end" },
      { x: pt.x + d + 6, y: pt.y - 20, anchor: "start" },
      { x: pt.x - d - 6, y: pt.y - 20, anchor: "end" },
    ];
    // Third ring, desktop only: 12 angles x 3 radii around the mark, rounded to a tenth so the result is stable. Only reached when every near and far spot is blocked.
    const wide = [];
    for (const R of [d + 24, d + 38, d + 52]) {
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        const c = Math.cos(a);
        wide.push({
          x: Math.round((pt.x + R * c) * 10) / 10,
          y: Math.round((pt.y + R * Math.sin(a) * 0.6 + 3.5) * 10) / 10,
          anchor: c > 0.35 ? "start" : c < -0.35 ? "end" : "middle",
        });
      }
    }
    const rectOf = (s) => {
      const x0 = s.anchor === "start" ? s.x : s.anchor === "end" ? s.x - w : s.x - w / 2;
      return [x0 - 1, s.y - LH + 2, x0 + w + 1, s.y + 2];
    };

    let chosen = null;
    let chosenRect = null;
    const pickFree = (list) => {
      for (const s of list) {
        const r = rectOf(s);
        if (!inBox(r, EDGE) || hit(r)) continue;
        chosen = s;
        chosenRect = r;
        return true;
      }
      return false;
    };
    if (!pickFree(near) && !opts.strict && !pickFree(far)) pickFree(wide);

    // Nothing free: take the spot that covers the least (not simply the first one), unless this is a phone and the coin isn't the kept one.
    if (!chosen && (!opts.strict || (opts.keep && pt.coin === opts.keep))) {
      let best = Infinity;
      for (const s of opts.strict ? [...near, ...far] : [...near, ...far, ...wide]) {
        const r = rectOf(s);
        if (!inBox(r, 0)) continue;
        const cover = taken.reduce((sum, t) => sum + area(r, t), 0);
        if (cover < best) { best = cover; chosen = s; chosenRect = r; }
      }
    }

    if (chosen && chosenRect) {
      taken.push(chosenRect);
      out.set(pt.coin, chosen);
    }
  }

  return out;
}
