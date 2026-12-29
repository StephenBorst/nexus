// Flow map, desktop: fit the plot to the points it shows, with the 0 / 0 axes always inside the frame.
// Units are the served positions in [-1, 1]; the plot draws them on a signed square-root scale, so the fit works in that space.

export const FLOW_FIT_MIN_SIDE = 0.2; // each side of zero keeps at least this share of the frame, so all four quadrants stay readable

/** @param {number} v @returns {number} */
export const symSqrt = (v) => Math.sign(v) * Math.sqrt(Math.abs(v));

/**
 * The drawn range of one axis, in square-root space.
 * @param {number[]} units served positions
 * @returns {{ lo: number, hi: number }} lo < 0 < hi
 */
export function fitAxis(units) {
  const v = units.filter(Number.isFinite).map(symSqrt);
  let lo = Math.min(0, ...v), hi = Math.max(0, ...v);
  if (hi - lo < 1e-6) return { lo: -1, hi: 1 };
  const k = FLOW_FIT_MIN_SIDE / (1 - FLOW_FIT_MIN_SIDE);
  lo = Math.min(lo, -hi * k);
  hi = Math.max(hi, -lo * k);
  return { lo, hi };
}

/**
 * Map a served position to pixels. Anything outside the range (an older trail point) stops at the frame.
 * @param {number} u @param {{ lo: number, hi: number }} d @param {number} from pixel at lo @param {number} to pixel at hi
 * @returns {number}
 */
export function fitPos(u, d, from, to) {
  const t = (symSqrt(u) - d.lo) / (d.hi - d.lo);
  return from + Math.max(0, Math.min(1, t)) * (to - from);
}

/**
 * The range in words, for the Legend.
 * @param {{ lo: number, hi: number }} d @param {string} cap the served cap, e.g. "3%"
 * @returns {string}
 */
export function fitRange(d, cap) {
  const c = parseFloat(cap);
  const at = (/** @type {number} */ v) => `${v < 0 ? "−" : "+"}${(v * v * c).toFixed(1)}%`;
  return `${at(d.lo)} to ${at(d.hi)}`;
}
