// The page shells (borst 2026-12-06, layout pass; display only). Two centered widths, so a click between top-level pages
// never moves the left edge:
//   READING  960 px: Spot, Feed, Proof (one column, one left/right edge).
//   TERMINAL 1400 px: the Lab (header, the status bar and the Runs grid share it).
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

// Bottom clearance for the floating ◆ copilot launcher (NexusAssistant.tsx), so it never sits on the last card's corner.
// Phone: the launcher is a 44px button 84px above the bottom (+ the safe-area inset); the phone scroller already pads for
// Orderly's banner (--nx-banner-height, index.css), so only 84 + 44 + a 12px gap is added here. Desktop: the 52px orb sits 16px
// up, so 16 + 52 + a 28px gap. Used by the two X-loop views only; every other reading page keeps readingShell's own bottom.
// 2026-12-21: the phone scaffold root pads the bottom nav + inset itself (--nx-nav-reserve), so a page only clears the launcher's
// own footprint above the bar: 12px gap + 44px button + 16px air. No inset term on phones.
export const LAUNCHER_CLEAR_PHONE = 72;
export const LAUNCHER_CLEAR_DESKTOP = 96;

/** @param {boolean} isMobile @param {{ top?: number }} [pad] @returns {Css} */
export function readingShellClearLauncher(isMobile, { top = 0 } = {}) {
  const x = readingInset(isMobile);
  const clear = isMobile ? `${LAUNCHER_CLEAR_PHONE}px` : `calc(var(--nx-safe-bottom, 0px) + ${LAUNCHER_CLEAR_DESKTOP}px)`;
  return { ...readingShell(isMobile, { top }), padding: `${top}px ${x}px ${clear}` };
}

// A full-bleed strip (border or background runs edge to edge) whose CONTENT sits on the Lab's rails.
/** @param {boolean} isMobile @param {{ top?: number, bottom?: number }} [pad] @returns {Css} */
export function terminalStrip(isMobile, { top = 0, bottom = 0 } = {}) {
  const x = terminalInset(isMobile);
  return { width: "100%", maxWidth: TERMINAL_W, margin: "0 auto", boxSizing: "border-box", padding: `${top}px ${x}px ${bottom}px` };
}

// Lab desktop grid, Runs mode (borst 2026-12-06): the Wire on the left rail, the Hero Table in the rest. The right-hand
// coin dock left first paint: a coin opens in the Inspector drawer (440 px) on a tap.
// 1440×900 pass (borst 2026-12-11, PR C): 23vw (331 px at 1440) so the Wire's four filter chips sit on one row.
export const TERMINAL_COLUMNS = "clamp(272px, 23vw, 336px) minmax(0, 1fr)";
export const TERMINAL_GAP = 20;
