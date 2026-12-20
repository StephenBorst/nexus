// Flow Map ambient trails (borst 2026-12-20, PR 5a). The payload's trail is the same 4h change measured 1, 2 and 3 hours
// earlier. For a volatile or clamped coin those points sit far apart, so drawing them as-is stretches a line across the
// whole plot (the "spiderweb"). This is the pure geometry that turns them into a short velocity vector instead: each
// step keeps its DIRECTION but is clipped to a maximum drawn length, and the chain is re-anchored at the coin so the
// vector always starts where the dot is. A step shorter than the cap is reproduced exactly. It reads nothing, formats
// nothing and draws nothing: FlowMap.tsx hands it pixel points and draws the segments it returns as static SVG lines.

/** A segment that had to be cut is drawn this much fainter than an uncut one at the same place in the trail. */
export const CLIPPED_FADE = 0.6;
/** Most steps a trail ever has: the payload carries three. */
export const TRAIL_MAX_STEPS = 3;

/**
 * @typedef {{ x: number, y: number }} TrailPoint a position in pixels
 * @typedef {{ x1: number, y1: number, x2: number, y2: number, fade: number, clipped: boolean }} TrailSegment
 *   (x1, y1) is the older end, (x2, y2) the end nearer the coin; fade is in (0, 1], 1 = a whole segment touching the coin
 */

/**
 * The short, direction-true vector for one resting coin.
 * Segments come back oldest first, so fade rises toward the coin. Each step keeps its direction and is cut to `maxSeg`
 * pixels; the chain is laid down from the coin outward. A step of zero length, or with a non-finite end, is skipped.
 * Nothing is mutated.
 * @param {Array<TrailPoint>} trail earlier positions in pixels, oldest first (the payload's trail mapped to pixels)
 * @param {TrailPoint} now the coin's own pixel position: where the vector is anchored
 * @param {number} maxSeg the longest one segment may be drawn, in pixels (> 0)
 * @param {number} [maxSteps] how many of the newest trail points to use (default 3)
 * @returns {Array<TrailSegment>} at most `maxSteps` segments, oldest first; [] when there is nothing to draw
 */
export function clipTrail(trail, now, maxSeg, maxSteps = TRAIL_MAX_STEPS) {
  if (!now || !Number.isFinite(now.x) || !Number.isFinite(now.y)) return [];
  if (!Array.isArray(trail) || !(maxSeg > 0) || !(maxSteps > 0)) return [];
  const pts = trail.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(-Math.floor(maxSteps));
  /** @type {Array<{ x1: number, y1: number, x2: number, y2: number, clipped: boolean }>} */
  const chain = [];
  let cur = { x: now.x, y: now.y };
  for (let k = pts.length - 1; k >= 0; k--) {
    const newer = k === pts.length - 1 ? now : pts[k + 1];
    const dx = pts[k].x - newer.x;
    const dy = pts[k].y - newer.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) continue;
    const clipped = len > maxSeg;
    const s = clipped ? maxSeg / len : 1;
    const end = { x: cur.x + dx * s, y: cur.y + dy * s };
    chain.push({ x1: end.x, y1: end.y, x2: cur.x, y2: cur.y, clipped });
    cur = end;
  }
  chain.reverse();
  return chain.map((c, i) => ({ ...c, fade: ((i + 1) / chain.length) * (c.clipped ? CLIPPED_FADE : 1) }));
}
