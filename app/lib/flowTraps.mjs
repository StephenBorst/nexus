// FLOW MAP "Traps" filter (borst 2026-12-20). A view over points the Flow Map already holds: no new fetch, no new field.
// A point is flagged when its 4h price and open-interest move sits in a quadrant where the side that added positions is
// now paying stretched funding AND is on the wrong end of the price move:
//   longs stuck  = price down, open interest up (New shorts quadrant), funding past the stated line with longs paying.
//   shorts stuck = price up, open interest up (New longs quadrant), funding past the stated line with shorts paying.
// Still a description of positioning, never a signal: the read says who is underwater and nothing about what happens next.
// The server already placed each point in a quadrant and finished its strings (flowMap.mjs); this file only reads those
// fields, so there is no number math here. Smart Money is not on the Flow Map's payload, so it is left out on purpose.

import { FLOW_DEFAULT_WINDOW, flowWindowId } from "./flowWindow.mjs";

export const TRAPS_LABEL = "Traps";
export const TRAPS_DIM = 0.2; // opacity of every coin that is not flagged while the filter is on

export const TRAPS_EMPTY = "Nothing is stuck right now. No market has funding stretched against the side that added positions, so nothing is highlighted.";

/** "LONGS_STUCK" | "SHORTS_STUCK" | null for one Flow Map point. Needs a quadrant and a read funding ring. */
export function trapKind(p) {
  const f = p && p.funding;
  if (!f || f.state !== "past") return null;
  if (p.quadrant === "NEW_SHORTS" && f.sign > 0) return "LONGS_STUCK";
  if (p.quadrant === "NEW_LONGS" && f.sign < 0) return "SHORTS_STUCK";
  return null;
}

export const isTrap = (p) => trapKind(p) !== null;

/** The flagged coins, as a Set for the plot to test each dot against. */
export function trapSet(points) {
  return new Set((Array.isArray(points) ? points : []).filter(isTrap).map((p) => p.coin));
}

// The server's own finished strings ("−1.20%", "+3.10%"): drop the sign, the words carry the direction.
const unsigned = (s) => String(s ?? "").replace(/^[+−-]/, "");

/**
 * One plain-English sentence pair for a flagged point; null for any other point.
 * @param {any} p a Flow Map point
 * @param {string} [windowId] "1h" | "4h" | "24h" (the window of the map it came from); anything else is 4h
 * @returns {string | null}
 */
export function trapRead(p, windowId = FLOW_DEFAULT_WINDOW) {
  const w = flowWindowId(windowId);
  const kind = trapKind(p);
  if (!kind) return null;
  const move = `${p.coin} ${kind === "LONGS_STUCK" ? "fell" : "rose"} ${unsigned(p.price)} in ${w} while open interest rose ${unsigned(p.oi)}`;
  return kind === "LONGS_STUCK"
    ? `${move} and longs pay stretched funding. Longs who added are underwater.`
    : `${move} and shorts pay stretched funding. Shorts who added are underwater.`;
}

/** The line under the plot while the filter is on and no flagged coin is selected. */
export function trapsNote(points) {
  const count = trapSet(points).size;
  if (count === 0) return { count, line: TRAPS_EMPTY };
  return { count, line: `${count} ${count === 1 ? "market looks" : "markets look"} stuck. Tap a highlighted coin for the read.` };
}

/**
 * The toggle: flips the filter. Turning it on drops a pinned coin that is not flagged (its dimmed dot would hide the pin);
 * turning it off keeps whatever is pinned.
 * @returns {{ on: boolean, sel: string | null }}
 */
export function toggleTraps(on, sel, points) {
  const next = !on;
  if (!next || !sel) return { on: next, sel: sel ?? null };
  const pinned = (Array.isArray(points) ? points : []).find((p) => p.coin === sel);
  return { on: next, sel: pinned && isTrap(pinned) ? sel : null };
}
