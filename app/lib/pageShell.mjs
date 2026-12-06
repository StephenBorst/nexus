// The page shells (borst 2026-12-06, layout pass; display only). Two centered widths, so a click between top-level pages
// never moves the left edge:
//   READING  960 px: Spot, Feed, Proof (one column, one left/right edge).
//   TERMINAL 1400 px: the Lab (header, Regime line, PAPER OPEN strip, pipeline bar and the 3-column grid share it).
// Only the top nav and the ticker run full-bleed. Inline styles can't use media queries, so the inset is a function.
export const READING_W = 960;
export const TERMINAL_W = 1400;

// Reading shell inset: 24 px desktop, 16 px phone. The Lab keeps its own established inset (20 / 14) on every strip.
export const readingInset = (isMobile) => (isMobile ? 16 : 24);
export const terminalInset = (isMobile) => (isMobile ? 14 : 20);

/** @typedef {import("react").CSSProperties} Css */

// Always centered, never shrink-to-fit: width 100% + border-box means a flex parent can't leave it lopsided.
/** @param {boolean} isMobile @param {{ top?: number, bottom?: number }} [pad] @returns {Css} */
export function readingShell(isMobile, { top = 0, bottom = 0 } = {}) {
  const x = readingInset(isMobile);
  return { width: "100%", maxWidth: READING_W, margin: "0 auto", boxSizing: "border-box", padding: `${top}px ${x}px ${bottom}px` };
}

// A full-bleed strip (border or background runs edge to edge) whose CONTENT sits on the Lab's rails.
/** @param {boolean} isMobile @param {{ top?: number, bottom?: number }} [pad] @returns {Css} */
export function terminalStrip(isMobile, { top = 0, bottom = 0 } = {}) {
  const x = terminalInset(isMobile);
  return { width: "100%", maxWidth: TERMINAL_W, margin: "0 auto", boxSizing: "border-box", padding: `${top}px ${x}px ${bottom}px` };
}

// Lab desktop grid: rails ease in between 1280 and ~1430 px so the middle table keeps room (it clipped its last column).
export const TERMINAL_COLUMNS = "clamp(260px, 21vw, 300px) minmax(0, 1fr) clamp(320px, 26vw, 380px)";
export const TERMINAL_GAP = 20;
