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

const QUAD_ORDER = [
  { id: "NEW_LONGS", shortLabel: "adding longs", label: "New longs" },
  { id: "SHORT_COVERING", shortLabel: "short-covering", label: "Short covering" },
  { id: "NEW_SHORTS", shortLabel: "new shorts", label: "New shorts" },
  { id: "LONG_LIQUIDATION", shortLabel: "long liquidation", label: "Long liquidation" },
];

/**
 * Returns a crisp, strictly factual 1-line summary of current flow and segment counts/percentages for the skew bar.
 * @param {Array<{ quadrant?: string | null }>} points
 * @returns {FlowStory}
 */
export function flowStorySummary(points) {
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
      text: "All markets flat over the last 4h",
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
 * Tries 6 discrete positions around the point, penalizing overlap with previously placed labels and dots.
 * @param {Array<{ coin: string, x: number, y: number }>} pts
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
  const taken = pts.map((pt) => [pt.x - 7, pt.y - 7, pt.x + 7, pt.y + 7]);
  const hit = (r) => taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);

  for (const pt of pts) {
    if (!pt || !pt.coin) continue;
    const w = pt.coin.length * CH_W;
    const tries = [
      { x: pt.x + 9, y: pt.y + 3.5, anchor: "start" },
      { x: pt.x - 9, y: pt.y + 3.5, anchor: "end" },
      { x: pt.x, y: pt.y - 9, anchor: "middle" },
      { x: pt.x, y: pt.y + 16, anchor: "middle" },
      { x: pt.x + 8, y: pt.y - 7, anchor: "start" },
      { x: pt.x - 8, y: pt.y + 14, anchor: "end" },
      { x: pt.x + 12, y: pt.y - 12, anchor: "start" },
      { x: pt.x - 12, y: pt.y - 12, anchor: "end" },
    ];

    let chosen = null;
    let chosenRect = null;

    for (const s of tries) {
      const x0 = s.anchor === "start" ? s.x : s.anchor === "end" ? s.x - w : s.x - w / 2;
      const r = [x0 - 1, s.y - LH + 2, x0 + w + 1, s.y + 2];
      if (r[0] < box.x0 + 1 || r[2] > box.x1 - 1 || r[1] < box.y0 + 1 || r[3] > box.y1 - 1) continue;
      if (hit(r)) continue;
      chosen = s;
      chosenRect = r;
      break;
    }

    // If all strict non-overlapping spots failed, gently pick the spot with minimal overlap rather than dropping
    if (!chosen && (!opts.strict || (opts.keep && pt.coin === opts.keep))) {
      for (const s of tries) {
        const x0 = s.anchor === "start" ? s.x : s.anchor === "end" ? s.x - w : s.x - w / 2;
        const r = [x0 - 1, s.y - LH + 2, x0 + w + 1, s.y + 2];
        if (r[0] < box.x0 || r[2] > box.x1 || r[1] < box.y0 || r[3] > box.y1) continue;
        chosen = s;
        chosenRect = r;
        break;
      }
    }

    if (chosen && chosenRect) {
      taken.push(chosenRect);
      out.set(pt.coin, chosen);
    }
  }

  return out;
}
