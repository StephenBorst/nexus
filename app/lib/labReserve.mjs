// ── Space the Lab holds for a board while it is still READING (borst 2026-12-17, the /lab layout-shift pass) ─────────
// On a phone with an empty store (a new device, cleared storage, the first visit after onboarding) /lab scored CLS 0.61
// (Pixel 5, Slow 4G, recorded og data): the status bar rendered nothing until a read landed and then appeared 114 px tall,
// and the Hero Table's one-line "Reading every market…" became a 1,361 px table that pushed the Wire out of view. Each
// board now holds its loaded height from first paint. The status bar keeps it in every state (its lines centred, so an
// unread bar is a padded bar, not a box: collapsing on a failure jumped the page by 46 px, CLS 0.73 with og down); the
// Hero Table only while reading (a 520 px box around one failure line would be an empty card). The numbers are the loaded heights measured on 2026-12-17 (tools: the CLS
// probe in the PR); the boards look the same once loaded. Tested (labReserve.test.mjs).

/** The status bar's inner strip (padding included, border-box), held in every state, lines centred:
 *  phone = both halves wrap (regime + its chip on two lines, the strategies line + "Full record" on three); desktop =
 *  one row (the 32 px link + 6 + 6). */
export const STATUS_BAR_MIN_H = Object.freeze({ mobile: 113, desktop: 44 });

/** The Hero Table's reading placeholder on a phone: about the shortest table Active serves (pills + three coin groups +
 *  its note), so the Wire under it stays below the fold until the table lands. Desktop: none (the table sits beside the
 *  Wire, not above it). */
export const HERO_READING_MIN_H_MOBILE = 520;

/** The status bar's height floor: reading, read or unread alike, so no state change moves the page under it. */
export function statusBarMinHeight(isMobile) {
  return isMobile ? STATUS_BAR_MIN_H.mobile : STATUS_BAR_MIN_H.desktop;
}
