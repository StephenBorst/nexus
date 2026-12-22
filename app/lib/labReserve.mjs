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

// ── Trade and /proof hold their space the same way (2026-12-22, phone CLS 0.94 and 0.17 before) ─────────────────────
/** Orderly's phone chart (@orderly.network/trading 3.5.0, tradingview.script): its height, the range its drag handle
 *  allows, and the key it keeps a dragged height under. */
export const PHONE_CHART = Object.freeze({ key: "TRADINGVIEW_MOBILE_HEIGHT", min: 234, max: 354 });

/** The height the phone chart will draw at: what this device dragged it to, else the SDK's default (its max). */
export function phoneChartHeight(stored) {
  let v = null;
  try { v = stored == null ? null : JSON.parse(stored); } catch { v = null; }
  return typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.round(v), PHONE_CHART.min), PHONE_CHART.max) : PHONE_CHART.max;
}

/** /proof's "Closest to 30-trade verdict" card, full (3 rows on a phone, 4 on desktop), while the counts are unread. */
export const PROOF_RUNS_MIN_H = Object.freeze({ mobile: 188, desktop: 230 });

/** The status bar's height floor: reading, read or unread alike, so no state change moves the page under it. */
export function statusBarMinHeight(isMobile) {
  return isMobile ? STATUS_BAR_MIN_H.mobile : STATUS_BAR_MIN_H.desktop;
}
